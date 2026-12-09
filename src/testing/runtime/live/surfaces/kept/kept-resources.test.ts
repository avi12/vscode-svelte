import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode, createPanel } from "#testing/runtime/fake-vscode.ts";

const SCOPE = "background";
const NAME = "Checks";
const URI = "file:///sample";

function setUp() {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: {
      ...fake.module,
      window: {
        ...fake.module.window,
        createWebviewPanel: (..._args: unknown[]) => createPanel()
      }
    },
    swapMessage: "liveSwap"
  });
  /** One generation's code, run as the entrypoint's. */
  function run<T>(task: () => T) {
    return live.runInScope({
      scope: SCOPE,
      task
    });
  }
  return {
    fake,
    live,
    run,
    api: live.api
  };
}

test("a swap hands the next generation the open terminals of the same name", async () => {
  const { fake, live, run, api } = setUp();
  const [first, second] = run(() => [api.window.createTerminal(NAME), api.window.createTerminal({ name: NAME })]);
  assert.notEqual(first, second);

  // What the host does: the entrypoint's subscriptions first, then what it registered
  first.dispose();
  live.disposeGeneration(SCOPE);
  await nextTurn();

  assert.deepEqual(
    fake.terminals.map(terminal => terminal.isDisposed),
    [false, false]
  );
  assert.equal(
    run(() => api.window.createTerminal(NAME)),
    first
  );
  assert.equal(
    run(() => api.window.createTerminal({ name: NAME })),
    second
  );
  run(() => api.window.createTerminal(NAME));
  assert.equal(fake.terminals.length, 3);
});

test("a terminal in another folder, of another entrypoint, or that exited is not handed over", () => {
  const { fake, live, run, api } = setUp();
  const first = run(() => api.window.createTerminal(NAME));
  live.disposeGeneration(SCOPE);

  run(() =>
    api.window.createTerminal({
      name: NAME,
      cwd: "/other"
    })
  );
  live.runInScope({
    scope: "other",
    task: () => api.window.createTerminal(NAME)
  });
  assert.equal(fake.terminals.length, 3);
  Object.assign(first, {
    exitStatus: {
      code: 1
    }
  });
  assert.notEqual(
    run(() => api.window.createTerminal(NAME)),
    first
  );
});

test("the extension's own dispose still closes a terminal, and shutdown leaves the others open", async () => {
  const { fake, live, run, api } = setUp();
  const closed = run(() => api.window.createTerminal(NAME));
  closed.dispose();
  const replacement = run(() => api.window.createTerminal(NAME));
  await nextTurn();

  assert.notEqual(replacement, closed);
  assert.deepEqual(live.dispose(), []);
  assert.deepEqual(
    fake.terminals.map(terminal => terminal.isDisposed),
    [true, false]
  );
});

test("a diagnostic collection keeps its problems while the next generation asks for it", async () => {
  const { fake, live, run, api } = setUp();
  const [kept, dropped] = run(() => [
    api.languages.createDiagnosticCollection("kept"),
    api.languages.createDiagnosticCollection("dropped")
  ]);
  fake.collections[0]?.entries.set(URI, ["problem"]);
  kept.dispose();
  live.disposeGeneration(SCOPE);
  const again = run(() => api.languages.createDiagnosticCollection("kept"));
  assert.deepEqual(await live.adoptViews(), []);
  await nextTurn();

  assert.equal(again, kept);
  assert.deepEqual(fake.collections[0]?.entries.get(URI), ["problem"]);
  assert.equal(fake.collections[0]?.isDisposed, false);
  assert.equal(fake.collections[1]?.isDisposed, true);
  assert.equal(dropped.name, "dropped");
  live.dispose();
  assert.equal(fake.collections[0]?.isDisposed, true);
});

test("a rename gives up every registration but the views, which go to the successor, and leaves the open panel", () => {
  const { fake, live, run, api } = setUp();
  const provider = Object({ resolveCustomTextEditor() {} });
  const view = Object({ resolveWebviewView() {} });
  function register() {
    api.window.registerCustomEditorProvider("lab.counter", provider);
    api.window.registerWebviewViewProvider("lab.view", view);
  }
  run(register);
  const panel = run(() => api.window.createWebviewPanel("lab.panel", "Panel", 1));
  let isClosed = false;
  panel.onDidDispose(() => (isClosed = true));

  const { errors, openPages } = live.releaseRegistrations();

  assert.deepEqual(errors, []);
  assert.equal(openPages, 1);
  assert.equal(isClosed, false);
  // The successor registers the same custom editor, as does this one again after a rename is taken back; the view type
  // stays registered, and whoever registers it next takes it over instead of registering it twice
  fake.module.window.registerCustomEditorProvider("lab.counter", provider).dispose();
  assert.equal(fake.providers.has("lab.view"), true);
  run(register);
});
