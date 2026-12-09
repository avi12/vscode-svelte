import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import {
  createEventEmitter,
  createFakeVscode,
  createPanel,
  fakeTextDocument,
  fakeUri
} from "#testing/runtime/fake-vscode.ts";

const SWAP_MESSAGE = "liveSwap";
const VIEW_TYPE = "sample.editor";
const PAGE_SHELL = "<!doctype html><div id=app></div>";

function setUp() {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: SWAP_MESSAGE
  });
  return {
    fake,
    live,
    api: live.api
  };
}

/** Which generation a sample provider belongs to. */
interface Recording {
  name: string;
}

function textProvider({ resolved, name }: Recording & { resolved: string[] }) {
  const provider: vscode.CustomTextEditorProvider = {
    resolveCustomTextEditor(_document, panel) {
      resolved.push(name);
      panel.webview.html = PAGE_SHELL;
      panel.onDidChangeViewState(() => {});
    }
  };
  return provider;
}

interface SampleDocument extends vscode.CustomDocument {
  readonly openedBy: string;
}

/** A generation's editable provider, recording what it is asked to do under its `name`. */
function editableProvider({ calls, name }: Recording & { calls: string[] }) {
  const changes = createEventEmitter<vscode.CustomDocumentEditEvent<SampleDocument>>();
  const documents: SampleDocument[] = [];
  async function record({ call, document }: { call: string; document: SampleDocument }) {
    calls.push(`${name} ${call} ${document.openedBy}`);
  }
  const provider: vscode.CustomEditorProvider<SampleDocument> = {
    onDidChangeCustomDocument: changes.event,
    openCustomDocument(uri) {
      const document = {
        uri,
        openedBy: name,
        dispose: () => calls.push(`dispose ${name}`)
      };
      documents.push(document);
      calls.push(`${name} open`);
      return document;
    },
    resolveCustomEditor(document, panel) {
      panel.webview.html = PAGE_SHELL;
      return record({
        call: "resolve",
        document
      });
    },
    saveCustomDocument: document =>
      record({
        call: "save",
        document
      }),
    saveCustomDocumentAs: document =>
      record({
        call: "saveAs",
        document
      }),
    revertCustomDocument: document =>
      record({
        call: "revert",
        document
      }),
    async backupCustomDocument(document) {
      await record({
        call: "backup",
        document
      });
      return {
        id: name,
        delete() {}
      };
    }
  };
  return {
    provider,
    changes,
    documents
  };
}

test("an open text editor is resolved again by the new provider, keeping its page", async () => {
  const { fake, live, api } = setUp();
  const resolved: string[] = [];
  api.window.registerCustomEditorProvider(
    VIEW_TYPE,
    textProvider({
      resolved,
      name: "first"
    })
  );
  const panel = createPanel();
  await fake.textEditor(VIEW_TYPE).resolveCustomTextEditor(fakeTextDocument(), panel.asPanel(), fake.token);

  live.disposeGeneration();
  // The one left is the loader's, which outlives generations
  assert.equal(panel.viewStateListeners, 1);
  // The fake throws on a second real registration of the view type
  api.window.registerCustomEditorProvider(
    VIEW_TYPE,
    textProvider({
      resolved,
      name: "second"
    })
  );
  assert.deepEqual(await live.adoptViews(), []);

  assert.deepEqual(resolved, ["first", "second"]);
  assert.equal(panel.viewStateListeners, 2);
  assert.equal(panel.webview.htmlLoads, 1);
  assert.deepEqual(panel.webview.posted, [{ [SWAP_MESSAGE]: true }]);

  panel.dispose();
  live.disposeGeneration();
  api.window.registerCustomEditorProvider(
    VIEW_TYPE,
    textProvider({
      resolved,
      name: "third"
    })
  );
  await live.adoptViews();
  assert.equal(resolved.length, 2);

  live.dispose();
  assert.equal(fake.editors.size, 0);
});

test("a clean custom document is opened again by the new provider, and changes reach VS Code", async () => {
  const { fake, live, api } = setUp();
  const calls: string[] = [];
  api.window.registerCustomEditorProvider(
    VIEW_TYPE,
    editableProvider({
      calls,
      name: "first"
    }).provider
  );
  const held = fake.editableEditor(VIEW_TYPE);
  const changed: vscode.CustomDocument[] = [];
  held.onDidChangeCustomDocument(event => changed.push(event.document));
  const handle = await held.openCustomDocument(
    fakeUri("/sample"),
    {
      backupId: undefined,
      untitledDocumentData: undefined
    },
    fake.token
  );
  const panel = createPanel();
  await held.resolveCustomEditor(handle, panel.asPanel(), fake.token);

  live.disposeGeneration();
  const second = editableProvider({
    calls,
    name: "second"
  });
  api.window.registerCustomEditorProvider(VIEW_TYPE, second.provider);
  assert.deepEqual(await live.adoptViews(), []);
  await held.saveCustomDocument(handle, fake.token);

  assert.deepEqual(calls, [
    "first open",
    "first resolve first",
    "second open",
    "dispose first",
    "second resolve second",
    "second save second"
  ]);
  assert.deepEqual(panel.webview.posted, [{ [SWAP_MESSAGE]: true }]);

  const [document] = second.documents;
  assert.ok(document);
  second.changes.fire({
    document,
    undo() {},
    redo() {}
  });
  assert.equal(changed.length, 1);
  assert.equal(changed[0], handle);
});

test("an edited custom document is handed to the new provider as it is", async () => {
  const { fake, live, api } = setUp();
  const calls: string[] = [];
  const first = editableProvider({
    calls,
    name: "first"
  });
  api.window.registerCustomEditorProvider(VIEW_TYPE, first.provider);
  const held = fake.editableEditor(VIEW_TYPE);
  const handle = await held.openCustomDocument(
    fakeUri("/sample"),
    {
      backupId: undefined,
      untitledDocumentData: undefined
    },
    fake.token
  );
  await held.resolveCustomEditor(handle, createPanel().asPanel(), fake.token);
  const [document] = first.documents;
  assert.ok(document);
  first.changes.fire({
    document,
    undo() {},
    redo() {}
  });

  live.disposeGeneration();
  assert.equal(first.changes.listenerCount, 0);
  api.window.registerCustomEditorProvider(
    VIEW_TYPE,
    editableProvider({
      calls,
      name: "second"
    }).provider
  );
  await live.adoptViews();
  await held.revertCustomDocument(handle, fake.token);
  await handle.dispose();

  assert.deepEqual(calls.slice(2), ["second resolve first", "second revert first", "dispose first"]);
});

test("a read-only editor opened between generations is opened by the next one", async () => {
  const { fake, live, api } = setUp();
  const calls: string[] = [];
  const { openCustomDocument, resolveCustomEditor } = editableProvider({
    calls,
    name: "first"
  }).provider;
  api.window.registerCustomEditorProvider(VIEW_TYPE, {
    openCustomDocument,
    resolveCustomEditor
  });
  const held = fake.readonlyEditor(VIEW_TYPE);
  assert.ok(!("saveCustomDocument" in held));
  live.disposeGeneration();
  const handle = await held.openCustomDocument(
    fakeUri("/sample"),
    {
      backupId: undefined,
      untitledDocumentData: undefined
    },
    fake.token
  );
  await held.resolveCustomEditor(handle, createPanel().asPanel(), fake.token);
  assert.deepEqual(calls, []);

  const second = editableProvider({
    calls,
    name: "second"
  }).provider;
  api.window.registerCustomEditorProvider(VIEW_TYPE, {
    openCustomDocument: second.openCustomDocument,
    resolveCustomEditor: second.resolveCustomEditor
  });
  assert.deepEqual(await live.adoptViews(), []);
  assert.deepEqual(calls, ["second open", "second resolve second"]);
});
