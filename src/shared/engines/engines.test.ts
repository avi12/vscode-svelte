import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { compareVersions } from "#runtime/shared/versions.ts";
import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";

import table from "./engines.generated.json" with { type: "json" };
import { enginesFor, oldestEnginesOf } from "./oldest-engines.ts";
import { targetsFor } from "./targets.ts";

const VSCODE_1_105 = {
  vscode: "1.105.0",
  chromium: 138,
  node: "22.19",
  nodeV8: 124
};

describe("the oldest engines of an extension", () => {
  let root = "";

  before(() => {
    root = mkdtempSync(path.join(tmpdir(), "engines-"));
  });

  after(() => {
    rmSync(root, {
      recursive: true,
      force: true
    });
  });

  function enginesOf(manifest: Record<string, unknown>) {
    writeFileSync(path.join(root, MANIFEST_FILE), JSON.stringify(manifest));
    return oldestEnginesOf(root);
  }

  it("takes the lowest version of the range, and the older JavaScript of a remote server", () => {
    assert.deepEqual(
      enginesOf({
        engines: {
          vscode: "^1.105.0"
        }
      }),
      VSCODE_1_105
    );
  });

  it("takes the desktop's JavaScript for an extension that never runs remotely", () => {
    const { nodeV8 } = enginesOf({
      engines: {
        vscode: "^1.105.0"
      },
      extensionKind: ["ui"]
    });
    assert.equal(nodeV8, VSCODE_1_105.chromium);
  });

  it("takes the engines of the last change before a version the table does not name", () => {
    assert.deepEqual(
      enginesFor({
        range: ">=1.105.1",
        isLocalOnly: false
      }),
      {
        ...VSCODE_1_105,
        vscode: "1.105.1"
      }
    );
  });

  it("takes the oldest engines for no range, and the newest for a version after the table", () => {
    const [first] = table;
    assert.equal(enginesOf({}).chromium, first?.chromium);
    assert.equal(
      enginesOf({
        engines: {
          vscode: "*"
        }
      }).chromium,
      first?.chromium
    );
    assert.equal(
      enginesOf({
        engines: {
          vscode: "^9.0.0"
        }
      }).chromium,
      table.at(-1)?.chromium
    );
  });

  it("lists the versions in order, which the lookup needs", () => {
    const versions = table.map(({ vscode }) => vscode);
    assert.deepEqual(
      versions,
      versions.toSorted((version, other) =>
        compareVersions({
          version,
          other
        })
      )
    );
  });
});

describe("the build targets", () => {
  it("follow the engines, with one entry in each list of a script that lacks `using`", () => {
    assert.deepEqual(targetsFor(VSCODE_1_105), {
      node: ["chrome138", "node22"],
      web: ["chrome138", "firefox140", "safari18.4", "node22"],
      page: ["chrome138", "node22"],
      css: ["chrome138", "firefox255"]
    });
  });
});
