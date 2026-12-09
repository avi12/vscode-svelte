// What the loader does when it follows the dev loop: a rename's data, new proposals and a changed plugin entry
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { leave, receive } from "#runtime/companions/carryover.cjs";
import { BUNDLES_FILE as bundlesFile, PLAN_PATH as planPath } from "#runtime/companions/files.cjs";
import { followCompanions } from "#runtime/companions/follow.cjs";

function folder(context: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-follow-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  return root;
}

function memento(values: Map<string, unknown>) {
  return {
    keys: () => [...values.keys()],
    get: (key: string) => values.get(key),
    update: async (key: string, value: unknown) => values.set(key, value)
  };
}

function installed({ id, storage }: { id: string; storage: string }) {
  const state = new Map<string, unknown>();
  const secrets = new Map<string, string>();
  const context = Object({
    extension: {
      id
    },
    globalState: memento(state),
    workspaceState: memento(new Map()),
    secrets: {
      keys: async () => [...secrets.keys()],
      get: async (key: string) => secrets.get(key),
      store: async (key: string, value: string) => secrets.set(key, value)
    },
    globalStorageUri: {
      fsPath: path.join(storage, id)
    }
  });
  return {
    context,
    state,
    secrets
  };
}

test("a renamed extension takes the old one's state and files, keeping its own, and no secret", async context => {
  const storage = folder(context);
  const old = installed({
    id: "me.old",
    storage
  });
  const next = installed({
    id: "me.new",
    storage
  });
  old.state.set("count", 3).set("kept", "old");
  next.state.set("kept", "new");
  old.secrets.set("token", "secret-value");
  mkdirSync(path.join(storage, "me.old"));
  writeFileSync(path.join(storage, "me.old", "data.txt"), "data");

  await leave({
    context: old.context,
    successor: "Me.New"
  });
  const shared = Symbol.for("vscode-svelte.carried-state");
  const waiting: Map<string, unknown> = Object(globalThis)[shared];
  assert.ok(!JSON.stringify([...waiting]).includes("secret-value"));
  const lines: string[] = [];
  await receive({
    context: next.context,
    log: line => lines.push(line)
  });

  assert.deepEqual(Object.fromEntries(next.state), {
    count: 3,
    kept: "new"
  });
  assert.equal(next.secrets.size, 0);
  assert.match(lines[0] ?? "", /secrets stay with the old id/u);
  assert.ok(existsSync(path.join(storage, "me.new", "data.txt")));
});

test("a changed plugin entry restarts the TypeScript server, and a new proposal reaches the running extension", async context => {
  const root = folder(context);
  const hot = path.join(root, ".vscode-svelte");
  const plan = path.join(root, ...planPath);
  mkdirSync(path.dirname(plan), { recursive: true });
  const commands: string[] = [];
  const description: Record<string, unknown> = {};
  const follow = followCompanions({
    vscode: Object({
      commands: {
        executeCommand: async (command: string) => commands.push(command)
      },
      env: {
        language: "en"
      },
      extensions: {
        getExtension: () => ({ packageJSON: description })
      }
    }),
    context: Object({
      extensionPath: root,
      extension: {
        id: "me.sample",
        packageJSON: description
      }
    }),
    visibleViews: () => [],
    log() {},
    onAdded() {}
  });
  const bundles: string[][] = [];
  const stop = follow.watchBundles(files => bundles.push(files));
  context.after(() => {
    stop();
    rmSync(hot, {
      recursive: true,
      force: true
    });
  });

  writeFileSync(
    plan,
    JSON.stringify({
      manifest: {
        enabledApiProposals: ["editorInsets"]
      }
    })
  );
  await follow.reconcile();
  assert.deepEqual(description["enabledApiProposals"], ["editorInsets"]);

  const files = ["node_modules/hints/index.js", "out/servers/lint.cjs"];
  writeFileSync(path.join(path.dirname(plan), bundlesFile), JSON.stringify({ files }));
  for (let attempt = 0; attempt < 100 && bundles.length === 0; attempt++) {
    await wait(100);
  }
  assert.deepEqual(commands, ["typescript.restartTsServer"]);
  assert.deepEqual(bundles, [["out/servers/lint.cjs"]]);
});
