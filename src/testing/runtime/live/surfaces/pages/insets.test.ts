import assert from "node:assert/strict";
import { test } from "node:test";

import { createInsetKeeper, HELD_MILLISECONDS } from "#runtime/live/surfaces/insets.ts";

function fakeWindow() {
  const made: { disposed: boolean }[] = [];
  return {
    made,
    createWebviewTextEditorInset() {
      const inset = {
        disposed: false,
        webview: {
          html: ""
        },
        onDidDispose: () => ({ dispose() {} }),
        dispose() {
          inset.disposed = true;
        }
      };
      made.push(inset);
      return inset;
    }
  };
}

const editor = {
  document: {
    uri: "file:///a.ts"
  },
  viewColumn: 1
};

test("a swap hands the inset to the next version with its page as it was", () => {
  const window = fakeWindow();
  const keeper = createInsetKeeper({ window });
  const first = keeper.create(editor, 3, 10);
  first.webview.html = "page";

  keeper.beginSwap();
  first.dispose();
  const second = keeper.create(editor, 3, 10);
  second.webview.html = "another page";
  keeper.endSwap();

  assert.equal(window.made.length, 1);
  assert.equal(second.webview.html, "page");
  assert.equal(window.made[0]?.disposed, false);
  keeper.dispose();
});

test("outside a swap an inset is disposed at once", () => {
  const window = fakeWindow();
  const keeper = createInsetKeeper({ window });

  keeper.create(editor, 3, 10).dispose();

  assert.equal(window.made[0]?.disposed, true);
});

test("an inset kept across a swap keeps its document when the policy changed", () => {
  const keeper = createInsetKeeper({ window: fakeWindow() });
  function shell(policy: string) {
    return `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
  }

  const first = keeper.create(editor, 3, 10);
  first.webview.html = shell("connect-src a");

  keeper.beginSwap();
  first.dispose();
  const second = keeper.create(editor, 3, 10);
  second.webview.html = shell("connect-src b");
  keeper.endSwap();

  // A later render of the new version is still the pending change
  second.webview.html = shell("connect-src b");
  assert.equal(second.webview.html, shell("connect-src a"));
  keeper.dispose();
});

test("a swap that moves an inset opens it at the new line and closes the old one", context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const window = fakeWindow();
  const keeper = createInsetKeeper({ window });
  const first = keeper.create(editor, 2, 10);

  keeper.beginSwap();
  first.dispose();
  keeper.create(editor, 5, 10);
  keeper.endSwap();
  context.mock.timers.tick(HELD_MILLISECONDS);

  assert.deepEqual(
    window.made.map(inset => inset.disposed),
    [true, false]
  );
  keeper.dispose();
});
