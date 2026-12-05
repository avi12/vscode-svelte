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

test("a swap keeps an open quick pick, with its value and rows, set up by the new code", async () => {
  const { boxes, commands, swapTo } = setUpSwaps();
  const accepted: string[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.QUICK_PICK,
    command: "a.pick",
    onQuickPick(quickPick: { title: string; items: object[]; onDidAccept(listener: () => void): unknown }) {
      quickPick.title = version;
      quickPick.items = [{ label: "one" }, { label: "two" }];
      quickPick.onDidAccept(() => accepted.push(version));
    }
  }));
  await swapTo(before);
  commands.get("a.pick")?.();
  const [box] = boxes;
  assert.ok(box);
  box.value = "tw";
  box.activeItems = box.items.slice(1);
  await swapTo(after);
  box.accept();
  assert.deepEqual([boxes.length, box.isDisposed], [1, false]);
  assert.deepEqual([box.title, box.value, box.activeItems], ["new", "tw", [{ label: "two" }]]);
  assert.deepEqual(accepted, ["new"]);
});

test("a kept input box takes no default over what was typed, and nothing from the old code", async () => {
  const { boxes, commands, swapTo } = setUpSwaps();
  const late: (() => void)[] = [];
  const [before, after] = versions(version => ({
    kind: EntrypointKind.INPUT_BOX,
    command: "a.input",
    onInputBox(inputBox: { title: string; value: string; prompt?: string; hide(): void }) {
      if (version === "old") {
        inputBox.prompt = "only old";
        late.push(() => {
          inputBox.title = "late";
          inputBox.hide();
        });
      }

      inputBox.title = version;
      inputBox.value = "default";
    }
  }));
  await swapTo(before);
  assert.equal(boxes.length, 0);
  commands.get("a.input")?.();
  const [box] = boxes;
  assert.ok(box);
  box.value = "typed";
  await swapTo(after);
  late[0]?.();
  assert.deepEqual([boxes.length, box.title, box.value, box.isDisposed], [1, "new", "typed", false]);
  box.hide();
  assert.equal(box.isDisposed, true);
});

test("a box whose kind changed is opened anew with what was typed", async () => {
  const { boxes, commands, swapTo } = setUpSwaps();
  await swapTo({
    kind: EntrypointKind.INPUT_BOX,
    command: "a.ask",
    onInputBox() {}
  });
  commands.get("a.ask")?.();
  const [first] = boxes;
  assert.ok(first);
  first.value = "typed";
  await swapTo({
    kind: EntrypointKind.QUICK_PICK,
    command: "a.ask",
    onQuickPick() {}
  });
  const second = boxes[1];
  assert.ok(second);
  assert.deepEqual([first.isDisposed, second.value, second.isShown], [true, "typed", true]);
});

test("a swap closes a box whose command is gone", async () => {
  const { boxes, commands, swapTo } = setUpSwaps();
  const [before, after] = versions(version => ({
    kind: EntrypointKind.INPUT_BOX,
    command: `a.${version}`,
    onInputBox() {}
  }));
  await swapTo(before);
  commands.get("a.old")?.();
  await swapTo(after);
  assert.deepEqual([boxes.length, boxes[0]?.isDisposed], [1, true]);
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
