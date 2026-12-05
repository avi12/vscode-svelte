// What each `define*` wrapper puts on screen is still there after a swap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { LISTENER_REGISTRATIONS } from "#runtime/entrypoints/listener-registrations.cjs";
import { REGISTRATIONS } from "#runtime/entrypoints/registrations.cjs";
import { UI_REGISTRATIONS } from "#runtime/entrypoints/ui-registrations.cjs";
import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const SCOPE = "background";
/** What the host hands a registration, untyped: each wrapper takes its own definition. */
type Given = ReturnType<typeof JSON.parse>;

const COMMAND = "sample.open";
const ITEM = "sample.item";

function setUp() {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap"
  });
  /** What the host hands every registration. */
  const parts: Given = JSON.parse("{}");
  parts.vscode = live.api;
  parts.context = {
    subscriptions: []
  };
  /** One generation: runs `register` as the entrypoint, answering how the host swaps it out. */
  async function generation(register: (given: Given) => { dispose(): unknown }) {
    const registration = live.runInScope({
      scope: SCOPE,
      task: () => register(parts)
    });
    return {
      registration,
      async swapOut() {
        registration.dispose();
        assert.deepEqual(live.disposeGeneration(SCOPE), []);
        await nextTurn();
      }
    };
  }
  async function endSwap() {
    assert.deepEqual(await live.adoptViews(), []);
    await nextTurn();
  }
  return {
    fake,
    live,
    generation,
    endSwap
  };
}

/** Registers twice with a swap between, as an edit does. */
async function swapped(register: (given: Given) => { dispose(): unknown }) {
  const world = setUp();
  const first = await world.generation(register);
  await first.swapOut();
  const second = await world.generation(register);
  await world.endSwap();
  return {
    ...world,
    first: first.registration,
    second: second.registration
  };
}

test("a terminal stays open, and the command shows it again", async () => {
  const { fake, live, generation, endSwap } = setUp();
  function register(given: Given) {
    return UI_REGISTRATIONS.terminal({
      ...given,
      definition: {
        command: COMMAND,
        createOptions: () => ({
          name: "Checks"
        })
      }
    });
  }
  const first = await generation(register);
  fake.module.commands.executeCommand(COMMAND);
  await first.swapOut();
  await generation(register);
  await endSwap();
  live.api.commands.executeCommand(COMMAND);

  assert.equal(fake.terminals.length, 1);
  assert.equal(fake.terminals[0]?.isDisposed, false);
});

for (const kind of ["quickPick", "inputBox"] as const) {
  test(`an open ${kind} comes back with what was typed, under the new code`, async () => {
    const { fake, generation, endSwap } = setUp();
    function register(title: string) {
      function setTitle(box: { title: string }) {
        box.title = title;
      }
      return (given: Given) =>
        UI_REGISTRATIONS[kind]({
          ...given,
          definition: {
            command: COMMAND,
            onQuickPick: setTitle,
            onInputBox: setTitle
          }
        });
    }
    const first = await generation(register("old"));
    fake.module.commands.executeCommand(COMMAND);
    const box = fake.boxes[0];
    assert.ok(box);
    box.value = "typed";
    await first.swapOut();
    await generation(register("new"));
    await endSwap();

    const again = fake.boxes[1];
    assert.ok(again);
    assert.equal(box.isDisposed, true);
    assert.deepEqual([again.title, again.value, again.isOpen], ["new", "typed", true]);
  });
}

for (const kind of ["outputChannel", "logOutputChannel"] as const) {
  test(`an ${kind} keeps its log`, async () => {
    const { fake } = await swapped(given =>
      UI_REGISTRATIONS[kind]({
        ...given,
        definition: {
          name: "Sample",
          onChannel: (channel: { appendLine(line: string): void }) => channel.appendLine("started")
        }
      })
    );

    assert.equal(fake.channels.length, 1);
    assert.deepEqual(fake.channels[0]?.lines, ["started", "started"]);
    assert.equal(fake.channels[0]?.disposed, false);
  });
}

test("a language status item stays, without a second one of its id", async () => {
  const { fake, first, second } = await swapped(given =>
    UI_REGISTRATIONS.languageStatusItem({
      ...given,
      definition: {
        id: ITEM,
        selector: "sample",
        text: "ready"
      }
    })
  );

  assert.equal(second, first);
  assert.equal(fake.languageStatusItems.size, 1);
});

test("a status bar item stays", async () => {
  const { fake, first, second } = await swapped(given =>
    REGISTRATIONS.statusBarItem({
      ...given,
      definition: {
        id: ITEM,
        name: "Sample",
        text: "ready"
      }
    })
  );

  assert.equal(second, first);
  assert.deepEqual(fake.disposals, []);
});

test("a decoration type of the same options keeps its decorations; a changed one is replaced", async () => {
  const { fake, generation, endSwap } = setUp();
  function register(color: string) {
    return (given: Given) =>
      REGISTRATIONS.decorationType({
        ...given,
        definition: {
          options: {
            color
          },
          onDecorationType() {}
        }
      });
  }
  const first = await generation(register("red"));
  await first.swapOut();
  const second = await generation(register("red"));
  await endSwap();
  assert.equal(second.registration, first.registration);
  assert.deepEqual(fake.disposals, []);

  await second.swapOut();
  await generation(register("blue"));
  await endSwap();
  assert.deepEqual(fake.disposals, [JSON.stringify({ color: "red" })]);
});

test("a diagnostic collection keeps its problems", async () => {
  let runs = 0;
  const { fake, first, second } = await swapped(given =>
    LISTENER_REGISTRATIONS.diagnosticCollection({
      ...given,
      definition: {
        name: "sample",
        onCollection() {
          runs++;
        }
      }
    })
  );

  assert.equal(runs, 2);
  assert.equal(second, first);
  assert.equal(fake.collections[0]?.isDisposed, false);
});
