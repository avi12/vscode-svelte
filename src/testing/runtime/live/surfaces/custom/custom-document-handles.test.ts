import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import type { HandoffCustomEditorProvider } from "#entrypoint/define.ts";
import { createEventEmitter, createPanel, fakeUri } from "#testing/runtime/fake-vscode.ts";
import { setUpLive } from "#testing/runtime/live/fakes/set-up.ts";

const VIEW_TYPE = "sample.editor";

function isEdit(event: object): event is vscode.CustomDocumentEditEvent {
  return "undo" in event;
}

/** A provider whose documents start a handle, named for the code and the call, in each of their methods. */
async function setUp({ handoffVersion }: { handoffVersion?: number } = {}) {
  const { fake, api, handles, run, endGeneration, endSwap } = setUpLive();
  const ended: string[] = [];
  function start(name: string) {
    handles.own({
      handle: name,
      cancel: () => ended.push(name)
    });
  }
  function register(name: string) {
    const changes = createEventEmitter<vscode.CustomDocumentEditEvent & { edit: null }>();
    let latest: vscode.CustomDocument | undefined;
    function create({ uri, call }: { uri: vscode.Uri; call: string }) {
      start(`${name} ${call}`);
      latest = {
        uri,
        dispose() {}
      };
      return latest;
    }
    const provider: HandoffCustomEditorProvider<vscode.CustomDocument, null, null> | vscode.CustomEditorProvider = {
      ...(handoffVersion !== undefined && {
        handoffVersion
      }),
      handoff: () => null,
      adopt: uri =>
        create({
          uri,
          call: "adopt"
        }),
      undoEdit() {},
      redoEdit() {},
      onDidChangeCustomDocument: changes.event,
      openCustomDocument: uri =>
        create({
          uri,
          call: "open"
        }),
      resolveCustomEditor() {},
      async saveCustomDocument() {
        start(`${name} save`);
      },
      async saveCustomDocumentAs() {},
      async revertCustomDocument() {},
      async backupCustomDocument() {
        return {
          id: name,
          delete() {}
        };
      }
    };
    run(() => api.window.registerCustomEditorProvider(VIEW_TYPE, provider));
    return () => {
      assert.ok(latest);
      changes.fire({
        document: latest,
        undo: () => start(`${name} undo`),
        redo() {},
        edit: null
      });
    };
  }

  const edit = register("old");
  const held = fake.editableEditor(VIEW_TYPE);
  const edits: vscode.CustomDocumentEditEvent[] = [];
  held.onDidChangeCustomDocument(event => {
    if (isEdit(event)) {
      edits.push(event);
    }
  });
  const handle = await held.openCustomDocument(
    fakeUri("/drawing"),
    {
      backupId: undefined,
      untitledDocumentData: undefined
    },
    fake.token
  );
  await held.resolveCustomEditor(handle, createPanel().asPanel(), fake.token);

  async function swap() {
    await endGeneration();
    // What VS Code's own calls started is tagged with no entrypoint and the clock's first generation
    handles.release({
      scope: undefined,
      generation: 0
    });
    register("new");
    await endSwap();
  }

  return {
    ended,
    edit,
    edits,
    swap,
    handle,
    save: () => held.saveCustomDocument(handle, fake.token)
  };
}

/** Lets the promises behind a document's disposal settle. */
function settle() {
  return new Promise(setImmediate);
}

test("what an edited document's code starts lives as long as the document that keeps that code", async () => {
  const { ended, edit, edits, swap, save, handle } = await setUp();
  edit();

  await swap();
  await edits[0]?.undo();
  await save();
  assert.deepEqual(ended, []);

  handle.dispose();
  await settle();
  assert.deepEqual(ended.toSorted(), ["new save", "old open", "old undo"]);
});

test("what a document opened again had started ends with it", async () => {
  const { ended, swap } = await setUp();

  await swap();

  assert.deepEqual(ended, ["old open"]);
});

test("what a handed off document had started stays with the document that took it over", async () => {
  const { ended, edit, swap, handle } = await setUp({ handoffVersion: 1 });
  edit();

  await swap();
  assert.deepEqual(ended, []);

  handle.dispose();
  await settle();
  assert.deepEqual(ended.toSorted(), ["new adopt", "old open"]);
});
