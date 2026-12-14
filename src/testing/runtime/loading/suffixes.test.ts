import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import * as z from "zod";

import { discoverEntrypoints, HostTarget } from "#runtime/entrypoints/discover.ts";
import { ENTRYPOINT_SUFFIXES } from "#runtime/entrypoints/suffixes.ts";

const table = z
  .object({ kinds: z.array(z.object({ newSuffix: z.string() })) })
  .parse(JSON.parse(readFileSync(path.resolve("migrations.json"), "utf8")));

function makeFolder(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "suffixes-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }

  return root;
}

describe("entrypoint suffixes", () => {
  it("are the ones migrations.json names", () => {
    assert.deepEqual([...ENTRYPOINT_SUFFIXES], [...new Set(table.kinds.map(({ newSuffix }) => newSuffix))].sort());
  });

  it("name an entrypoint without being part of its name, before the host it is limited to", () => {
    const root = makeFolder({
      "entrypoints/greet.command.ts": "",
      "entrypoints/plain.ts": "",
      "entrypoints/info.output-channel.web.ts": "",
      "entrypoints/dir.provider/index.ts": "",
      "entrypoints/helper.test.ts": "",
      "entrypoints/utils.d.ts": ""
    });
    const { hosts } = discoverEntrypoints({
      root,
      folder: "entrypoints",
      pageEntry: "main.ts"
    });
    assert.deepEqual(
      hosts.map(({ name, target }) => [name, target]),
      [
        ["dir", undefined],
        ["greet", undefined],
        ["info", HostTarget.WEB],
        ["plain", undefined]
      ]
    );
  });
});
