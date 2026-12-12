import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { HOST_SWAP_MESSAGE } from "#shared/protocol.ts";
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { fakeEditor, useFakeVscode } from "#testing/window/fake-vscode-module.ts";

import type { PageInset } from "./page-inset.ts";

useFakeVscode();
const { LOAD_WAIT_MILLISECONDS, PAINT_WAIT_MILLISECONDS, SNAPSHOT_WAIT_MILLISECONDS } = await import("./handover.ts");
const { openLiveInset, SETTLE_MILLISECONDS } = await import("./live-inset.ts");

/** An inset whose page says it keeps `kept`, and sends a first message when told to load. */
function fakeInset({
  kept,
  snapshot
}: {
  kept?: unknown;
  snapshot?: string | undefined;
} = {}) {
  const disposals: (() => void)[] = [];
  const listeners = new Set<(message: unknown) => void>();
  const state = {
    isDisposed: false
  };

  function say(message: unknown) {
    for (const listener of listeners) {
      listener(message);
    }
  }

  const inset = fakeOf<PageInset>({
    webview: {
      onDidReceiveMessage(listener: (message: unknown) => void) {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
      async postMessage() {
        const left = {
          state: kept,
          ...(snapshot !== undefined && {
            snapshot
          })
        };
        say({ [HOST_SWAP_MESSAGE]: left });
        return true;
      }
    },
    onDidDispose(listener: () => void) {
      disposals.push(listener);
      return { dispose: () => undefined };
    },
    dispose() {
      state.isDisposed = true;
      for (const listener of disposals.splice(0)) {
        listener();
      }
    }
  });
  return {
    inset,
    state,
    load: () => say("ready")
  };
}

/** Lets what the last tick started run up to its next wait. */
function settled() {
  return new Promise(resolve => setImmediate(resolve));
}

/** A sticky inset by `natural`, in an editor of 1000 lines that shows `first` to `last`. */
function open({
  context,
  natural,
  height,
  codeLines,
  snapshot
}: {
  context: TestContext;
  natural: number;
  height: number;
  codeLines: number;
  snapshot?: string;
}) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  fakeEditor.calls.length = 0;
  let scroll: ((event: { textEditor: unknown }) => void) | undefined;
  fakeEditor.answers.set("onDidChangeTextEditorVisibleRanges", (listener: typeof scroll) => {
    scroll = listener;
    return { dispose: () => undefined };
  });
  const span = {
    start: {
      line: 90
    },
    end: {
      line: 129
    }
  };
  const editor = fakeOf<Parameters<typeof openLiveInset>[0]["editor"]>({
    visibleRanges: [span],
    document: {
      lineCount: 1000
    }
  });
  const made: (ReturnType<typeof fakeInset> & {
    line: number;
    height: number;
    handed: unknown;
  })[] = [];
  const wanted = {
    natural,
    height,
    codeLines
  };
  const live = openLiveInset<number>({
    editor,
    isSticky: true,
    wanted,
    apply: line => ({
      ...wanted,
      natural: line
    }),
    open({ line, height, handover }) {
      const next = {
        ...fakeInset({
          kept: "draft",
          snapshot
        }),
        line,
        height,
        handed: handover?.state
      };
      made.push(next);
      return next.inset;
    }
  });
  assert.ok(live);

  async function show({ first, last }: { first: number; last: number }) {
    span.start.line = first;
    span.end.line = last;
    scroll?.({ textEditor: editor });
    context.mock.timers.tick(SETTLE_MILLISECONDS);
    await settled();
  }

  async function finishLoading() {
    made.at(-1)?.load();
    await settled();
    context.mock.timers.tick(PAINT_WAIT_MILLISECONDS);
    await settled();
  }

  return {
    live,
    made,
    show,
    finishLoading
  };
}

test("a move keeps the old page until the new one runs, and hands it the state", async context => {
  const { live, made, show, finishLoading } = open({
    context,
    natural: 100,
    height: 10,
    codeLines: 1
  });
  let disposals = 0;
  live.onDidDispose(() => disposals++);

  await show({
    first: 300,
    last: 339
  });
  assert.deepEqual(
    made.map(({ line, state, handed }) => [line, state.isDisposed, handed]),
    [
      [100, false, undefined],
      [300, false, "draft"]
    ]
  );
  assert.equal(live.webview, made[1]?.inset.webview);

  await finishLoading();
  assert.equal(made[0]?.state.isDisposed, true);
  assert.equal(live.line, 300);
  assert.equal(disposals, 0);

  live.dispose();
  assert.equal(made[1]?.state.isDisposed, true);
  assert.equal(disposals, 1);
});

test("a page that stays silent does not keep the old one forever", async context => {
  const { made, show } = open({
    context,
    natural: 100,
    height: 10,
    codeLines: 1
  });
  await show({
    first: 300,
    last: 339
  });
  context.mock.timers.tick(LOAD_WAIT_MILLISECONDS);
  await settled();
  context.mock.timers.tick(PAINT_WAIT_MILLISECONDS);
  await settled();
  assert.equal(made[0]?.state.isDisposed, true);
});

test("a new inset that has the old page's picture does not wait for its script", async context => {
  const { made, show } = open({
    context,
    natural: 100,
    height: 10,
    codeLines: 1,
    snapshot: "<p>card</p>"
  });
  await show({
    first: 300,
    last: 339
  });
  context.mock.timers.tick(SNAPSHOT_WAIT_MILLISECONDS);
  await settled();
  context.mock.timers.tick(PAINT_WAIT_MILLISECONDS);
  await settled();
  assert.equal(made[0]?.state.isDisposed, true);
});

test("an old inset left above the screen is made up for by scrolling", async context => {
  const { live, made, show, finishLoading } = open({
    context,
    natural: 100,
    height: 10,
    codeLines: 1
  });
  Object.assign((await import("vscode")).window, { activeTextEditor: live.editor });
  await show({
    first: 300,
    last: 339
  });
  await finishLoading();
  assert.equal(made[0]?.state.isDisposed, true);
  assert.deepEqual(fakeEditor.calls.find(call => call.method === "executeCommand")?.args, [
    "editorScroll",
    {
      to: "up",
      by: "wrappedLine",
      value: 10
    }
  ]);
});

test("`update` moves the same inset to other lines", async context => {
  const { live, made, finishLoading } = open({
    context,
    natural: 100,
    height: 10,
    codeLines: 1
  });
  const updated = live.update(110);
  await settled();
  await finishLoading();
  await updated;
  assert.deepEqual(
    made.map(({ line }) => line),
    [100, 110]
  );
  assert.equal(live.line, 110);
});

test("a shorter editor reopens the inset shorter, once", async context => {
  const { live, made, show, finishLoading } = open({
    context,
    natural: 100,
    height: 30,
    codeLines: 20
  });
  // The inset takes its 18 rows from the 40, so 22 lines show
  await show({
    first: 90,
    last: 111
  });
  assert.equal(made.length, 1);

  // The window shrinks to 30 rows, then the new inset takes 10 of them
  await show({
    first: 90,
    last: 101
  });
  await finishLoading();
  await show({
    first: 90,
    last: 109
  });
  assert.deepEqual(
    made.map(({ height }) => height),
    [18, 10]
  );
  assert.equal(live.height, 10);
});
