// The tracked `vscode` of host modules: a generation's registrations and subscriptions end with it
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { createTrackedVscode } from "#runtime/host/vscode/index.ts";
import { createFake, FakeDisposable } from "#testing/runtime/tracked-vscode/fake.ts";

/** A host module's `activate`, as an edit of it would change it. */
function activate({
  vscode,
  seen,
  label
}: {
  vscode: ReturnType<typeof createFake>["real"];
  seen: string[];
  label: string;
}) {
  vscode.commands.registerCommand("ext.run", () => label);
  vscode.window.onDidChangeActiveColorTheme(value => seen.push(`${label}:${value}`));
}

test("ending a generation disposes a command and an event subscription", () => {
  const fake = createFake();
  const { vscode, dispose } = createTrackedVscode(fake.real);
  activate({
    vscode,
    seen: [],
    label: "v1"
  });
  assert.equal(fake.commands.size, 1);
  assert.equal(fake.listeners.size, 1);
  assert.deepEqual(dispose(), []);
  assert.equal(fake.commands.size, 0);
  assert.equal(fake.listeners.size, 0);
});

test("after many swaps exactly one registration and one listener remain, and an event fires once", () => {
  const fake = createFake();
  const seen: string[] = [];
  let generation = createTrackedVscode(fake.real);
  const swaps = 25;
  for (let version = 0; version <= swaps; version += 1) {
    generation.dispose();
    generation = createTrackedVscode(fake.real);
    activate({
      vscode: generation.vscode,
      seen,
      label: `v${version}`
    });
  }

  assert.equal(fake.commands.size, 1);
  assert.equal(fake.listeners.size, 1);
  fake.fire(7);
  assert.deepEqual(seen, [`v${swaps}:7`]);
  generation.dispose();
  assert.equal(fake.listeners.size, 0);
});

test("a listener VS Code still holds after the generation ended stays silent", () => {
  const fake = createFake();
  const seen: string[] = [];
  const { vscode, tracker } = createTrackedVscode(fake.real);
  vscode.window.onDidChangeActiveColorTheme(value => seen.push(`${value}`));
  const [held] = [...fake.listeners];
  tracker.dispose();
  held?.(1);
  assert.deepEqual(seen, []);
});

test("disposing the returned subscription unsubscribes the event", () => {
  const fake = createFake();
  const seen: number[] = [];
  const { vscode } = createTrackedVscode(fake.real);
  const subscription = vscode.window.onDidChangeActiveColorTheme(value => seen.push(value));
  fake.fire(1);
  subscription.dispose();
  fake.fire(2);
  assert.deepEqual(seen, [1]);
});

test("the disposables array and thisArgs of an event subscription are honoured", () => {
  const fake = createFake();
  const store: unknown[] = [];
  const seen: number[] = [];
  const owner = { seen };
  const { vscode } = createTrackedVscode(fake.real);
  vscode.window.onDidChangeActiveColorTheme(
    function (this: typeof owner, value) {
      this.seen.push(value);
    },
    owner,
    store
  );
  fake.fire(3);
  assert.equal(store.length, 1);
  assert.deepEqual(owner.seen, [3]);
});

test("a service object's own events are tracked too", () => {
  const fake = createFake();
  const { vscode, dispose } = createTrackedVscode(fake.real);
  vscode.window.tabGroups.onDidChangeTabs(() => undefined);
  assert.equal(fake.listeners.size, 1);
  dispose();
  assert.equal(fake.listeners.size, 0);
});

test("every disposable a call returns is recorded, and one failing dispose does not skip the rest", () => {
  const fake = createFake();
  const { vscode, tracker, dispose } = createTrackedVscode(fake.real);
  const failure = new Error("boom");
  vscode.window.createStatusBarItem();
  vscode.window.createStatusBarItem(failure);
  vscode.commands.registerCommand("a", () => undefined);
  assert.equal(tracker.size(), 3);
  assert.deepEqual(dispose(), [failure]);
  assert.deepEqual(
    fake.created.map(({ disposed }) => disposed),
    [1, 1, 1]
  );
});

test("plain reads, classes and non-disposable results pass through untouched", async () => {
  const fake = createFake();
  const { vscode } = createTrackedVscode(fake.real);
  assert.equal(vscode.version, "1.0.0");
  assert.equal(vscode.Disposable, FakeDisposable);
  assert.deepEqual(await vscode.commands.getCommands(), []);
  assert.equal(vscode.commands.registerCommand, vscode.commands.registerCommand);
  assert.equal(Reflect.get(vscode, "default"), vscode);
  assert.ok("window" in vscode);
  assert.ok(Object.keys(vscode.window).includes("createStatusBarItem"));
});

test("registering after the generation ended disposes at once", () => {
  const fake = createFake();
  const { vscode, dispose } = createTrackedVscode(fake.real);
  dispose();
  vscode.commands.registerCommand("late", () => undefined);
  assert.equal(fake.commands.size, 0);
});

test("handles of one generation resolve until it ends", () => {
  const fake = createFake();
  const { handles, dispose } = createTrackedVscode(fake.real);
  const item = new FakeDisposable(() => undefined);
  const id = handles.handleFor(item);
  assert.equal(handles.handleFor(item), id);
  assert.equal(handles.resolve(id), item);
  assert.ok(handles.release(id));
  assert.equal(handles.resolve(id), undefined);
  handles.handleFor(item);
  dispose();
  assert.equal(handles.size(), 0);
});

test("the shared part has no Node builtins, so the web host can run it", () => {
  const folder = new URL("../../../runtime/host/vscode/", import.meta.url);
  for (const file of readdirSync(folder)) {
    const source = readFileSync(new URL(file, folder), "utf8");
    assert.doesNotMatch(source, /from "node:|require\(|process\.|Buffer/u, file);
  }
});
