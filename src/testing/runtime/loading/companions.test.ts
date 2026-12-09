import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { HOT_FOLDER, LIST_FILE, PLAN_FILE, SEEDED_FILE } from "#runtime/companions/files.cjs";
import { followCompanions } from "#runtime/companions/follow.cjs";

const PREFIX = "me.sample-hot-";
const VERSION = "1.149.0";
const TIMEOUT_MILLISECONDS = 200;

function idSchema(entry: unknown) {
  return String(Object(Object(entry).identifier).id);
}

/** An installed extension with a plan of one companion, and what the window was told. */
function install({
  isFollowed,
  touch = [],
  description = {}
}: {
  isFollowed: boolean;
  touch?: string[];
  description?: object;
}) {
  const extensions = mkdtempSync(path.join(tmpdir(), "vscode-svelte-companions-"));
  const extensionPath = path.join(extensions, "me.sample-1.0.0");
  const hot = path.join(extensionPath, HOT_FOLDER);
  mkdirSync(hot, { recursive: true });
  const list = path.join(extensions, LIST_FILE);
  writeFileSync(
    list,
    JSON.stringify([
      {
        identifier: {
          id: "me.sample"
        }
      }
    ])
  );
  const companion = {
    id: `${PREFIX}commands-1`,
    version: "0.0.1",
    location: path.join(hot, "commands-1"),
    views: [],
    touch,
    isAfterOthers: false
  };
  const plan = {
    prefix: PREFIX,
    overlapping: [],
    contributes: {
      notebookRenderer: []
    },
    manifest: {
      displayName: "Sample 2",
      description: "%description%"
    },
    extensions: [companion]
  };
  writeFileSync(path.join(hot, PLAN_FILE), JSON.stringify(plan));
  function listed() {
    return JSON.parse(readFileSync(list, "utf8")).map(idSchema);
  }
  const warnings: string[] = [];
  const logged: string[] = [];
  const vscode = {
    version: VERSION,
    // A VS Code that no longer follows its list never shows the companion
    extensions: {
      getExtension(id: string) {
        const isListed = isFollowed && listed().includes(id);
        return isListed ? {} : undefined;
      }
    },
    commands: {
      executeCommand: async () => undefined
    },
    workspace: {
      getConfiguration: () => ({ inspect: () => undefined })
    },
    window: {
      showWarningMessage: async (message: string) => warnings.push(message)
    },
    Uri: {
      file: (file: string) => ({ toJSON: () => ({ path: pathToFileURL(file).pathname }) })
    }
  };
  const following = followCompanions({
    vscode: Object(vscode),
    context: Object({
      extensionPath,
      extension: {
        packageJSON: description
      },
      globalStorageUri: {
        fsPath: path.join(extensions, "storage", "me.sample")
      }
    }),
    visibleViews: () => [],
    log: message => logged.push(message),
    onAdded() {},
    timeout: TIMEOUT_MILLISECONDS
  });
  return {
    following,
    listed,
    warnings,
    logged,
    companion,
    extensionPath,
    plan,
    planFile: path.join(hot, PLAN_FILE)
  };
}

describe("companions", () => {
  it("count as listed when there is none, so activation may be left to its events", async () => {
    const { following, extensionPath, plan, planFile } = install({ isFollowed: true });
    writeFileSync(
      planFile,
      JSON.stringify({
        ...plan,
        extensions: []
      })
    );
    await following.reconcile();
    assert.ok(existsSync(path.join(extensionPath, HOT_FOLDER, SEEDED_FILE)));
  });

  it("tell once, in one line, when the companions of an older version that held a container are replaced", async () => {
    const { following, logged, plan, planFile, extensionPath } = install({ isFollowed: true });
    const list = path.join(extensionPath, "..", LIST_FILE);
    const legacy = `${PREFIX}container-box-1`;
    writeFileSync(
      list,
      JSON.stringify([
        {
          identifier: {
            id: "me.sample"
          }
        },
        {
          identifier: {
            id: legacy
          }
        }
      ])
    );
    writeFileSync(
      planFile,
      JSON.stringify({
        ...plan,
        legacy: [`${PREFIX}container-`]
      })
    );
    await following.reconcile();
    assert.equal(logged.filter(message => message.includes("panel may close once")).length, 1);
  });

  it("are added to the list beside what is there, and nothing is reported", async () => {
    const { following, listed, warnings, companion } = install({ isFollowed: true });
    await following.reconcile();
    assert.deepEqual(listed(), ["me.sample", companion.id]);
    assert.deepEqual(warnings, []);
  });

  it("report a VS Code that no longer follows its list once, naming the version, and change nothing else", async () => {
    const { following, listed, warnings, companion } = install({ isFollowed: false });
    await following.reconcile();
    await following.reconcile();
    assert.equal(warnings.length, 1);
    const [message = ""] = warnings;
    assert.match(message, /not applied: the changed contributions/u);
    assert.match(message, /Reload the window yourself/u);
    assert.match(message, /dev server needs an update to restore this hot swap \(VS Code 1\.149\.0\)/u);
    assert.deepEqual(listed(), ["me.sample", companion.id]);
  });

  it("give the running extension the source manifest's entries, keeping translated texts", async () => {
    const description = {
      displayName: "Sample",
      description: "A sample"
    };
    const { following } = install({
      isFollowed: true,
      description
    });
    await following.reconcile();
    assert.deepEqual(description, {
      displayName: "Sample 2",
      description: "A sample",
      contributes: {
        notebookRenderer: [],
        // Under dev every description holds it, so adding or removing it is a refresh of the preview
        "markdown.markdownItPlugins": true
      }
    });
  });

  it("report a VS Code that no longer lets the extension's description change", async () => {
    const { following, warnings } = install({
      isFollowed: true,
      description: Object.freeze({})
    });
    await following.reconcile();
    await following.reconcile();
    assert.equal(warnings.length, 1);
    assert.match(warnings.join(), /not applied: the changed manifest.+needs an update/u);
  });

  it("keep an error that is not VS Code's own, without a reload or a word about the framework", async () => {
    const missing = path.join(tmpdir(), "vscode-svelte-no-such-folder", "theme.json");
    const { following, warnings, logged } = install({
      isFollowed: true,
      touch: [missing]
    });
    await following.reconcile();
    assert.deepEqual(warnings, []);
    assert.match(logged.join(" "), /ENOENT/u);
    assert.doesNotMatch(logged.join(" "), /needs an update|Reload the window/u);
  });
});
