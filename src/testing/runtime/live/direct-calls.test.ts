// What code calling VS Code's API itself, without a `define*` wrapper, keeps over a swap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createEventEmitter, createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const SCOPE = "background";
const COMMAND = "sample.ask";
const ITEM = "sample.item";

function setUp() {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap"
  });
  /** One generation's code, run as the entrypoint's. */
  function run<T>(task: () => T) {
    return live.runInScope({
      scope: SCOPE,
      task
    });
  }
  /** What the host does between an edit and the new code. */
  async function endGeneration() {
    assert.deepEqual(live.disposeGeneration(SCOPE), []);
    await nextTurn();
  }
  async function endSwap() {
    assert.deepEqual(await live.adoptViews(), []);
    await nextTurn();
  }
  return {
    fake,
    api: live.api,
    run,
    endGeneration,
    endSwap
  };
}

for (const create of ["createQuickPick", "createInputBox"] as const) {
  test(`an open box from ${create} stays open over a swap, and nothing runs again`, async () => {
    const { fake, api, run, endGeneration, endSwap } = setUp();
    let runs = 0;
    function activate() {
      run(() =>
        api.commands.registerCommand(COMMAND, () => {
          runs++;
          api.window[create]().show();
        })
      );
    }
    activate();
    await endSwap();
    api.commands.executeCommand(COMMAND);
    const [box] = fake.boxes;
    assert.ok(box);
    box.value = "typed";

    await endGeneration();
    activate();
    await endSwap();

    assert.deepEqual([runs, fake.boxes.length], [1, 1]);
    assert.deepEqual([box.isOpen, box.isDisposed, box.value], [true, false, "typed"]);
  });
}

for (const source of ["an event listener", "a timer"] as const) {
  test(`a box opened from ${source} stays open over a swap`, async () => {
    const { fake, api, run, endGeneration, endSwap } = setUp();
    function open() {
      api.window.createInputBox().show();
    }
    await run(async () => {
      if (source === "a timer") {
        await nextTurn();
        open();
        return;
      }

      api.window.onDidChangeActiveColorTheme(open);
      fake.themeChanged.fire({});
    });
    await endGeneration();
    await endSwap();

    assert.deepEqual([fake.boxes[0]?.isOpen, fake.boxes[0]?.isDisposed], [true, false]);
  });
}

test("a box that activate shows gets back what was typed; one the code disposed does not come back", async () => {
  const { fake, api, run, endGeneration, endSwap } = setUp();
  function activate() {
    return run(() => {
      const box = api.window.createInputBox();
      box.show();
      return box;
    });
  }
  const first = activate();
  first.value = "typed";
  await endGeneration();
  const second = activate();
  await endSwap();
  assert.equal(second.value, "typed");

  second.dispose();
  await nextTurn();
  await endGeneration();
  assert.equal(activate().value, "");
  assert.equal(fake.boxes.length, 3);
});

for (const kind of ["statusBar", "languageStatus"] as const) {
  test(`a ${kind} item keeps what the code changed while running, except what the new code changes`, async () => {
    const { api, run, endGeneration, endSwap } = setUp();
    function activate(detail: string) {
      return run(() => {
        const item: object =
          kind === "statusBar"
            ? api.window.createStatusBarItem(ITEM)
            : api.languages.createLanguageStatusItem(ITEM, "sample");
        Object.assign(item, {
          text: "Idle",
          detail
        });
        return item;
      });
    }
    const item = activate("old");
    await endSwap();
    Object.assign(item, {
      text: "Indexed",
      detail: "running"
    });
    await endGeneration();
    const again = activate("new");
    await endSwap();

    assert.equal(again, item);
    assert.deepEqual(
      { ...item },
      {
        ...item,
        text: "Indexed",
        detail: "new"
      }
    );
  });
}

/** A pseudoterminal that logs what reaches it. */
function pseudoterminal({ version, log }: { version: string; log: string[] }) {
  const written = createEventEmitter<string>();
  const pty: vscode.Pseudoterminal = {
    onDidWrite: written.event,
    open: () => log.push(`${version} open`),
    close: () => log.push(`${version} close`),
    handleInput(data) {
      log.push(`${version} input ${data}`);
      written.fire(version);
    },
    setDimensions: ({ columns }) => log.push(`${version} columns ${columns}`)
  };
  return {
    pty,
    written
  };
}

test("a kept pseudoterminal's terminal runs the newest pty", async () => {
  const { fake, api, run, endGeneration } = setUp();
  const log: string[] = [];
  const output: string[] = [];
  const old = pseudoterminal({
    version: "old",
    log
  });
  const next = pseudoterminal({
    version: "new",
    log
  });
  function activate(pty: vscode.Pseudoterminal) {
    return run(() =>
      api.window.createTerminal({
        name: "Checks",
        pty
      })
    );
  }
  activate(old.pty);
  const relay = fake.terminals[0]?.creationOptions.pty;
  assert.ok(relay);
  relay.onDidWrite(data => output.push(data));
  relay.open({
    columns: 80,
    rows: 24
  });

  await endGeneration();
  activate(next.pty);
  relay.handleInput?.("a");
  relay.setDimensions?.({
    columns: 90,
    rows: 24
  });
  old.written.fire("stale");
  relay.close();

  assert.equal(fake.terminals.length, 1);
  assert.deepEqual(log, ["old open", "old close", "new open", "new input a", "new columns 90", "new close"]);
  assert.deepEqual(output, ["new"]);
});

for (const ask of ["showQuickPick", "showInputBox"] as const) {
  test(`a pending ${ask} is neither cancelled nor asked again by a swap`, async () => {
    const answered = Promise.withResolvers<string>();
    let asked = 0;
    const fake = createFakeVscode();
    const live = createLiveApi({
      vscode: {
        ...fake.module,
        window: {
          ...fake.module.window,
          [ask]() {
            asked++;
            return answered.promise;
          }
        }
      },
      swapMessage: "liveSwap"
    });
    const show: unknown = Object.entries(live.api.window).find(([name]) => name === ask)?.[1];
    assert.ok(typeof show === "function");
    const pending: unknown = show();
    live.disposeGeneration();
    await live.adoptViews();
    answered.resolve("typed");

    assert.equal(await pending, "typed");
    assert.equal(asked, 1);
  });
}
