import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { HOT_FOLDER, LIST_FILE, PLAN_FILE } from "#runtime/companions/files.cjs";
import { followCompanions } from "#runtime/companions/follow.cjs";

const PREFIX = "me.sample-hot-";
const CARRIER = `${PREFIX}gated-1`;
const COMMANDS = `${PREFIX}commands-1`;
const GATED = {
  chatSessions: [{ type: "agent" }],
  languageModelChatProviders: [{ vendor: "agent" }]
};

/**
 * A window that has just loaded with the plan's companions already on its list, which VS Code skips a built-in one of
 * as it loads (`isDropped`), and runs again once the list shows it added.
 */
function window({ isDropped, description }: { isDropped: boolean; description: object }) {
  const extensions = mkdtempSync(path.join(tmpdir(), "vscode-svelte-cold-start-"));
  const extensionPath = path.join(extensions, "me.sample-1.0.0");
  const hot = path.join(extensionPath, HOT_FOLDER);
  mkdirSync(hot, { recursive: true });
  const list = path.join(extensions, LIST_FILE);
  function companion({ id, isBuiltin }: { id: string; isBuiltin: boolean }) {
    return {
      id,
      version: "0.0.1",
      location: path.join(hot, id),
      views: [],
      touch: [],
      isAfterOthers: false,
      isBuiltin
    };
  }

  writeFileSync(
    list,
    JSON.stringify(
      [CARRIER, COMMANDS, "me.sample"].map(id => ({
        identifier: {
          id
        }
      }))
    )
  );
  writeFileSync(
    path.join(hot, PLAN_FILE),
    JSON.stringify({
      prefix: PREFIX,
      overlapping: [],
      contributes: GATED,
      manifest: {},
      extensions: [
        companion({
          id: CARRIER,
          isBuiltin: true
        }),
        companion({
          id: COMMANDS,
          isBuiltin: false
        })
      ]
    })
  );
  function listed() {
    const entries: {
      identifier: { id: string };
    }[] = JSON.parse(readFileSync(list, "utf8"));
    return entries.map(entry => entry.identifier.id);
  }

  let isRunning = !isDropped;
  const vscode = {
    version: "1.149.0",
    extensions: {
      all: [],
      getExtension(id: string) {
        const names = listed();
        const isAbsentCarrier = id === CARRIER && !names.includes(id);
        if (isAbsentCarrier) {
          // The list that no longer names it is what lets VS Code add it afterwards
          isRunning = true;
        }

        const isShown = names.includes(id) && (id !== CARRIER || isRunning);
        return isShown ? {} : undefined;
      }
    },
    commands: {
      executeCommand: async () => undefined
    },
    workspace: {
      getConfiguration: () => ({ inspect: () => undefined })
    },
    window: {
      showWarningMessage: async () => undefined,
      createStatusBarItem: () => ({
        show() {},
        dispose() {}
      })
    },
    Uri: {
      file: (file: string) => ({ toJSON: () => ({ path: pathToFileURL(file).pathname }) }),
      from: (parts: object) => parts
    }
  };
  const logged: string[] = [];
  const following = followCompanions({
    vscode: Object(vscode),
    context: Object({
      extensionPath,
      extension: {
        id: "me.sample",
        packageJSON: description
      },
      globalStorageUri: {
        fsPath: path.join(extensions, "storage", "me.sample")
      }
    }),
    visibleViews: () => [],
    log: message => logged.push(message),
    onAdded() {},
    timeout: 5000
  });
  return {
    following,
    listed,
    logged
  };
}

describe("the built-in carrier companion at a cold start", () => {
  it("is listed again when VS Code dropped it as the window loaded, without the others changing", async () => {
    const { following, listed, logged } = window({
      isDropped: true,
      // A window started without the extension's id: VS Code cleared the proposals
      description: {
        enabledApiProposals: [],
        contributes: {}
      }
    });
    await following.reconcile();
    assert.deepEqual([...listed()].sort(), [CARRIER, COMMANDS, "me.sample"].sort());
    assert.ok(
      logged.some(line => /1 added, 0 removed/u.test(line)),
      logged.join("\n")
    );
  });

  it("is left alone while VS Code runs it", async () => {
    const { following, logged } = window({
      isDropped: false,
      description: {
        enabledApiProposals: [],
        contributes: {}
      }
    });
    await following.reconcile();
    assert.deepEqual(logged, []);
  });

  it("is taken off the list, and not added, where the window loaded the types from the installed manifest", async () => {
    const { following, listed } = window({
      isDropped: true,
      // A window started with the extension's id: the proposals survived, and so did what they gate
      description: {
        enabledApiProposals: ["chatSessionsProvider"],
        contributes: GATED
      }
    });
    await following.reconcile();
    assert.deepEqual([...listed()].sort(), [COMMANDS, "me.sample"].sort());
  });

  it("is kept where the manifest holds the types but the window did not enable their proposals", async () => {
    const { following, listed } = window({
      isDropped: true,
      description: {
        enabledApiProposals: [],
        contributes: GATED
      }
    });
    await following.reconcile();
    assert.ok(listed().includes(CARRIER));
  });
});
