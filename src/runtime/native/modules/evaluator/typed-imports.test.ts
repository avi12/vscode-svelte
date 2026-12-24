import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { importAttributes } from "#shared/vite/import-attributes.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

import { assertSupported, ImportType, isSupported } from "./typed-imports.ts";

/** What is said after the name of the module that imports. */
const REFUSAL = /imports .*/u;

function refusalIn(error: unknown) {
  return REFUSAL.exec(String(error))?.[0];
}

/** What a build says of the import, if it refuses it. */
async function refusedByBuild(type: string) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-typed-imports-"));
  try {
    writeFileSync(path.join(root, "data.json"), "{}");
    const entry = path.join(root, "entry.js");
    writeFileSync(entry, `export { default } from "./data.json" with { type: ${JSON.stringify(type)} };\n`);
    const { build } = await importHostVite();
    await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [importAttributes({ isPage: false })],
      build: {
        write: false,
        ssr: entry
      }
    });
    return undefined;
  } catch (error) {
    return refusalIn(error);
  } finally {
    rmSync(root, {
      recursive: true,
      force: true
    });
  }
}

function refusedByDev(type: string) {
  try {
    assertSupported({
      attributes: {
        type
      },
      specifier: "./data.json",
      importer: "entry.js"
    });
    return undefined;
  } catch (error) {
    return refusalIn(error);
  }
}

describe("imports by attribute under dev", () => {
  for (const type of [...Object.values(ImportType), "css", "bytes"]) {
    it(`takes or refuses the type "${type}" as a build does, in the same words`, async () => {
      const refused = refusedByDev(type);
      assert.equal(refused, await refusedByBuild(type));
      assert.equal(refused === undefined, isSupported({ type }));
    });
  }

  it("refuses an attribute besides the type", () => {
    assert.throws(
      () =>
        assertSupported({
          attributes: {
            kind: "text"
          },
          specifier: "./a.txt",
          importer: "entry.js"
        }),
      {
        name: "TypeError",
        message: 'entry.js imports "./a.txt" with { kind: "text" }, which no import takes: leave the attribute out'
      }
    );
  });
});
