// What the user sees of each window, workspace and listener entrypoint survives a hot swap, and the new code applies
import assert from "node:assert/strict";
import { test } from "node:test";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import { setUpSwaps } from "#testing/runtime/registration/swap-fixture.ts";

/** Two versions of one entrypoint, which tell apart what they heard. */
function versions<Definition extends object>(define: (version: string) => Definition) {
  return [define("old"), define("new")] as const;
}

test("a swap keeps a terminal and its shell open, and the command shows that one", async () => {
  const { terminals, commands, swapTo } = setUpSwaps();
  const sent: string[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.TERMINAL,
    command: "a.shell",
    createOptions: () => ({ name: "Dev" }),
    onTerminal: () => sent.push(version)
  }));
  await swapTo(before);
  commands.get("a.shell")?.();
  await swapTo(after);
  commands.get("a.shell")?.();
  assert.deepEqual(
    terminals.map(terminal => terminal.isDisposed),
    [false]
  );
  assert.deepEqual(sent, ["old", "new"]);
});

test("a swap opens an open quick pick again with its value and rows, under the new code", async () => {
  const { boxes, commands, swapTo } = setUpSwaps();
  const [before, after] = versions(version => ({
    kind: EntrypointKind.QUICK_PICK,
    command: "a.pick",
    onQuickPick(quickPick: { title: string; items: object[] }) {
      quickPick.title = version;
      quickPick.items = [{ label: "one" }, { label: "two" }];
    }
  }));
  await swapTo(before);
  commands.get("a.pick")?.();
  const [first] = boxes;
  assert.ok(first);
  first.value = "tw";
  first.activeItems = first.items.slice(1);
  await swapTo(after);
  const second = boxes[1];
  assert.ok(second);
  assert.equal(first.isDisposed, true);
  assert.deepEqual(
    [second.title, second.value, second.activeItems, second.isShown],
    ["new", "tw", [{ label: "two" }], true]
  );
});

test("a swap opens an open input box again with what was typed, and no box that was closed", async () => {
  const { boxes, commands, swapTo } = setUpSwaps();
  const [before, after] = versions(version => ({
    kind: EntrypointKind.INPUT_BOX,
    command: "a.input",
    onInputBox(inputBox: { title: string; value: string }) {
      inputBox.title = version;
      inputBox.value = "default";
    }
  }));
  await swapTo(before);
  assert.equal(boxes.length, 0);
  commands.get("a.input")?.();
  const [first] = boxes;
  assert.ok(first);
  first.value = "typed";
  await swapTo(after);
  const second = boxes[1];
  assert.ok(second);
  assert.deepEqual([second.title, second.value, second.isShown], ["new", "typed", true]);
  second.dispose();
});

test("a swap keeps an output channel and its lines", async () => {
  const { fake, swapTo } = setUpSwaps();
  const [before, after] = versions(version => ({
    kind: EntrypointKind.OUTPUT_CHANNEL,
    name: "Log",
    onChannel: (channel: { appendLine(line: string): void }) => channel.appendLine(version)
  }));
  await swapTo(before);
  await swapTo(after);
  assert.deepEqual(
    fake.channels.map(channel => [channel.disposed, channel.lines]),
    [[false, ["old", "new"]]]
  );
});

test("a swap keeps a log output channel", async () => {
  const { fake, swapTo } = setUpSwaps();
  const [before, after] = versions(version => ({
    kind: EntrypointKind.LOG_OUTPUT_CHANNEL,
    name: "Log",
    onChannel: (channel: { appendLine(line: string): void }) => channel.appendLine(version)
  }));
  await swapTo(before);
  await swapTo(after);
  assert.deepEqual(
    fake.channels.map(channel => [channel.disposed, channel.lines]),
    [[false, ["old", "new"]]]
  );
});

test("a swap keeps the reported diagnostics", async () => {
  const { fake, swapTo } = setUpSwaps();
  const [before, after] = versions(version => ({
    kind: EntrypointKind.DIAGNOSTIC_COLLECTION,
    name: "Checks",
    onCollection(collection: { entries: Map<string, string[]> }) {
      collection.entries.set(version, [version]);
    }
  }));
  await swapTo(before);
  await swapTo(after);
  assert.deepEqual(
    fake.collections.map(collection => [collection.isDisposed, [...collection.entries.keys()]]),
    [[false, ["old", "new"]]]
  );
});

test("a swap keeps what a language status item shows by then, except what the new code changes", async () => {
  const { statusItems, swapTo } = setUpSwaps();
  const common = {
    kind: EntrypointKind.LANGUAGE_STATUS_ITEM,
    id: "a.status",
    selector: "markdown",
    text: "Idle"
  };
  await swapTo({
    ...common,
    detail: "old",
    name: "Dropped"
  });
  const [item] = statusItems;
  assert.ok(item);
  item["text"] = "Indexed 12 files";
  item["detail"] = "running";
  await swapTo({
    ...common,
    detail: "new"
  });
  assert.deepEqual(
    [statusItems.length, item["isDisposed"], item["text"], item["detail"], item["name"]],
    [1, false, "Indexed 12 files", "new", undefined]
  );
});

test("a swap keeps what a status bar item shows by then, except what the new code changes", async () => {
  const { barItems, swapTo } = setUpSwaps();
  const common = {
    kind: EntrypointKind.STATUS_BAR_ITEM,
    id: "a.bar",
    name: "Bar",
    text: "Idle"
  };
  await swapTo({
    ...common,
    tooltip: "old",
    command: "a.dropped"
  });
  const [item] = barItems;
  assert.ok(item);
  item["text"] = "Syncing";
  item["tooltip"] = "running";
  await swapTo({
    ...common,
    tooltip: "new"
  });
  assert.deepEqual(
    [barItems.length, item["isDisposed"], item["isShown"], item["text"], item["tooltip"], item["command"]],
    [1, false, true, "Syncing", "new", undefined]
  );
  await swapTo({
    ...common,
    tooltip: "new",
    isShown: false
  });
  assert.deepEqual([item["text"], item["isShown"]], ["Syncing", false]);
});

test("a swap moves a text editor command to the new code", async () => {
  const { commands, swapTo } = setUpSwaps();
  const ran: string[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.TEXT_EDITOR_COMMAND,
    command: "a.edit",
    callback: () => ran.push(version)
  }));
  await swapTo(before);
  await swapTo(after);
  commands.get("a.edit")?.();
  assert.deepEqual(ran, ["new"]);
});

test("a swap leaves only the new event listener listening", async () => {
  const { vscode, saved, swapTo } = setUpSwaps();
  const heard: string[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.EVENT_LISTENER,
    getEvent: () => vscode.workspace.onDidSaveTextDocument,
    listener: () => heard.push(version)
  }));
  await swapTo(before);
  await swapTo(after);
  saved.fire();
  assert.deepEqual(heard, ["new"]);
});

test("a swap replaces a file system watcher and its listeners", async () => {
  const { watched, watchers, swapTo } = setUpSwaps();
  const heard: string[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.FILE_SYSTEM_WATCHER,
    globPattern: "**/*",
    onDidChange: () => heard.push(version)
  }));
  await swapTo(before);
  await swapTo(after);
  watched.fire();
  assert.deepEqual(heard, ["new"]);
  assert.deepEqual(
    watchers.map(watcher => watcher.isDisposed),
    [true, false]
  );
});

test("a swap flushes the old telemetry logger and hands the new code a live one", async () => {
  const { loggers, swapTo } = setUpSwaps();
  const definition = {
    kind: EntrypointKind.TELEMETRY_LOGGER,
    createSender: () => ({}),
    onLogger() {}
  };
  await swapTo(definition);
  await swapTo({ ...definition });
  assert.deepEqual(
    loggers.map(logger => logger.isDisposed),
    [true, false]
  );
});

test("a swap leaves only the new renderer message listener listening", async () => {
  const { rendered, swapTo } = setUpSwaps();
  const heard: string[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.RENDERER_MESSAGING,
    rendererId: "a.renderer",
    onDidReceiveMessage: () => heard.push(version)
  }));
  await swapTo(before);
  await swapTo(after);
  rendered.fire({});
  assert.deepEqual(heard, ["new"]);
});
