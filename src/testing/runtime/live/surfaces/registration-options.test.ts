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
/** What VS Code is given: every type retains, and a page the code does not retain is discarded when hidden. */
const REGISTERED = RETAINED;
const REGISTERED_SEARCHABLE = {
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

test("a view type with nothing open is registered again at once", async () => {
  const { registered, lines, swap, view } = setUp();
  await swap(view());
  await swap(view(SEARCHABLE));
  assert.deepEqual(registered, [REGISTERED, REGISTERED_SEARCHABLE]);
  assert.equal(lines.length, 0);
});

test("a default said out loud changes nothing", async () => {
  const { fake, registered, lines, swap, view } = setUp();
  await swap(view());
  await fake.showView(VIEW_TYPE);
  await swap(
    view({
      webviewOptions: {
        retainContextWhenHidden: false
      }
    })
  );
  assert.equal(registered.length, 1);
  assert.equal(lines.length, 0);
});

test("an open view is left alone until the user closes it, with one line saying so", async () => {
  const { fake, registered, lines, swap, view } = setUp();
  await swap(view());
  const shown = await fake.showView(VIEW_TYPE);
  await swap(view(SEARCHABLE));
  await swap(view(SEARCHABLE));
  assert.equal(registered.length, 1);
  assert.equal(shown.webview.htmlLoads, 1);
  assert.deepEqual(lines, [`Pending: the new options of ${VIEW_TYPE} apply once you close what is open of it`]);

  shown.close();
  assert.deepEqual(registered, [REGISTERED, REGISTERED_SEARCHABLE]);
});

test("going back to the registered options drops the wait", async () => {
  const { fake, registered, swap, view } = setUp();
  await swap(view());
  const shown = await fake.showView(VIEW_TYPE);
  await swap(view(SEARCHABLE));
  await swap(view());
  shown.close();
  assert.equal(registered.length, 1);
});

test("custom editor options wait until the last editor of the type is closed", async () => {
  const { fake, live, registered, lines, swap } = setUp();
  const options = {
    supportsMultipleEditorsPerDocument: true
  };
  const provider: vscode.CustomTextEditorProvider = {
    resolveCustomTextEditor(_document, panel) {
      panel.webview.html = "<p></p>";
    }
  };
  function editor(next?: typeof options) {
    return () => live.api.window.registerCustomEditorProvider(VIEW_TYPE, provider, next);
  }
  await swap(editor());
  const panels = [createPanel(), createPanel()];
  for (const panel of panels) {
    await fake.textEditor(VIEW_TYPE).resolveCustomTextEditor(fakeTextDocument(), panel.asPanel(), fake.token);
  }

  await swap(editor(options));
  assert.equal(lines.length, 1);
  panels[0]?.dispose();
  assert.equal(registered.length, 1);
  panels[1]?.dispose();
  assert.deepEqual(registered, [
    REGISTERED,
    {
      ...options,
      ...RETAINED
    }
  ]);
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
