import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode, createPanel, fakeTextDocument } from "#testing/runtime/fake-vscode.ts";

const VIEW_TYPE = "sample.surface";
const SCOPE = "background";
const SEARCHABLE = {
  webviewOptions: {
    enableFindWidget: true
  }
};
const RETAINED = {
  webviewOptions: {
    retainContextWhenHidden: true
  }
};
/** What VS Code is given for every custom editor, whatever the code asks. */
const EDITOR = {
  supportsMultipleEditorsPerDocument: true,
  webviewOptions: {
    ...SEARCHABLE.webviewOptions,
    ...RETAINED.webviewOptions
  }
};

/** A live API on a VS Code that notes the options of each registration. */
function setUp() {
  const fake = createFakeVscode();
  /** The options of every registration made with VS Code, in order. */
  const registered: unknown[] = [];
  const lines: string[] = [];
  const live = createLiveApi({
    swapMessage: "liveSwap",
    note: line => lines.push(line),
    vscode: {
      ...fake.module,
      window: {
        ...fake.module.window,
        registerWebviewViewProvider(viewType: string, provider: vscode.WebviewViewProvider, options?: unknown) {
          registered.push(options);
          return fake.module.window.registerWebviewViewProvider(viewType, provider);
        },
        registerCustomEditorProvider(viewType: string, provider: unknown, options?: unknown) {
          registered.push(options);
          return fake.module.window.registerCustomEditorProvider(viewType, provider);
        }
      }
    }
  });
  /** One generation's activation, then what the host does after it. */
  async function swap(register: () => unknown) {
    assert.deepEqual(live.disposeGeneration(SCOPE), []);
    live.runInScope({
      scope: SCOPE,
      task: register
    });
    assert.deepEqual(await live.adoptViews(), []);
  }
  /** A generation's registration of the view with `options`. */
  function view(options?: object) {
    return () =>
      live.api.window.registerWebviewViewProvider(
        VIEW_TYPE,
        {
          resolveWebviewView(shown) {
            shown.webview.html = "<p></p>";
          }
        },
        options
      );
  }
  return {
    fake,
    live,
    registered,
    lines,
    swap,
    view
  };
}

test("a view type is registered once, retaining, whatever its options become", async () => {
  const { fake, registered, lines, swap, view } = setUp();
  await swap(view());
  await fake.showView(VIEW_TYPE);
  await swap(view(SEARCHABLE));
  await swap(view(RETAINED));
  assert.deepEqual(registered, [RETAINED]);
  assert.equal(lines.length, 0);
});

test("a custom editor's options change with editors open, without registering it again", async () => {
  const { fake, live, registered, lines, swap } = setUp();
  let reveals = 0;
  let closes = 0;
  const provider: vscode.CustomTextEditorProvider = {
    resolveCustomTextEditor(_document, panel) {
      panel.webview.html = "<p></p>";
    }
  };
  function editor(isMultiple: boolean) {
    const options = { supportsMultipleEditorsPerDocument: isMultiple };
    return () => live.api.window.registerCustomEditorProvider(VIEW_TYPE, provider, options);
  }
  const document = fakeTextDocument();
  async function openEditor() {
    const panel = createPanel().asPanel();
    Object.assign(panel, {
      reveal: () => reveals++,
      dispose: () => closes++
    });
    await fake.textEditor(VIEW_TYPE).resolveCustomTextEditor(document, panel, fake.token);
  }
  await swap(editor(false));
  await openEditor();
  await openEditor();
  // The second editor of a document gives way to the first
  assert.deepEqual([reveals, closes], [1, 1]);

  await swap(editor(true));
  await openEditor();
  assert.deepEqual([reveals, closes], [1, 1]);
  assert.deepEqual(registered, [EDITOR]);
  assert.equal(lines.length, 0);
});

test("whether a hidden page is retained changes with the view open, at once", async () => {
  const { fake, registered, lines, swap, view } = setUp();
  await swap(view(RETAINED));
  const shown = await fake.showView(VIEW_TYPE);
  shown.show();
  shown.hide();
  assert.equal(shown.webview.htmlLoads, 1);

  await swap(view());
  shown.show();
  shown.hide();
  assert.equal(shown.webview.htmlLoads, 2);
  assert.match(shown.webview.html, /^<p><\/p>/u);

  await swap(view(RETAINED));
  shown.show();
  shown.hide();
  assert.equal(shown.webview.htmlLoads, 2);
  assert.equal(registered.length, 1);
  assert.equal(lines.length, 0);
});
