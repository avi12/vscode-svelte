// An edited custom document with no handoff moves to new code through its backup, keeping its undo history
import assert from "node:assert/strict";
import { test } from "node:test";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createEventEmitter, createFakeVscode, createPanel, fakeUri } from "#testing/runtime/fake-vscode.ts";

type Any = ReturnType<typeof JSON.parse>;

const VIEW_TYPE = "sample.notes";

test("the backup opens in the new code, which also shows what undoing an older edit leaves", async () => {
  const fake = createFakeVscode();
  const backups = new Map<string, string[]>();
  const calls: string[] = [];
  const notes: string[] = [];
  const module: Any = {
    ...fake.module,
    Uri: {
      joinPath: (...[base, ...parts]: string[]) => [base, ...parts].join("/")
    }
  };
  const live = createLiveApi({
    vscode: module,
    swapMessage: "liveSwap",
    note: line => notes.push(line)
  });
  live.wrapContext({
    context: {
      globalStorageUri: "/storage"
    }
  });

  function register(version: string) {
    const changes = createEventEmitter<Any>();
    const documents: Any[] = [];
    const provider: Any = {
      onDidChangeCustomDocument: changes.event,
      openCustomDocument(uri: unknown, { backupId }: Any) {
        const document = {
          uri,
          lines: [...(backups.get(backupId) ?? [])],
          dispose: () => calls.push(`${version} dispose`)
        };
        documents.push(document);
        return document;
      },
      resolveCustomEditor(document: Any, panel: Any) {
        panel.webview.html = "<!doctype html>";
        calls.push(`${version} shows ${document.lines.join()}`);
      },
      async saveCustomDocument(document: Any) {
        calls.push(`${version} saves ${document.lines.join()}`);
      },
      async saveCustomDocumentAs() {},
      async revertCustomDocument() {},
      async backupCustomDocument(document: Any, { destination }: Any) {
        backups.set(destination, [...document.lines]);
        return {
          id: destination,
          delete: () => backups.delete(destination)
        };
      }
    };
    live.api.window.registerCustomEditorProvider(VIEW_TYPE, provider);
    return {
      write(line: string) {
        const document = documents.at(-1);
        document.lines.push(line);
        changes.fire({
          document,
          undo: () => document.lines.pop(),
          redo: () => document.lines.push(line)
        });
      }
    };
  }

  const first = register("first");
  const held = fake.editableEditor(VIEW_TYPE);
  const edits: Any[] = [];
  held.onDidChangeCustomDocument(event => edits.push(event));
  const handle = await held.openCustomDocument(
    fakeUri("/notes"),
    {
      backupId: undefined,
      untitledDocumentData: undefined
    },
    fake.token
  );
  await held.resolveCustomEditor(handle, createPanel().asPanel(), fake.token);
  first.write("a");
  first.write("b");

  live.disposeGeneration();
  const second = register("second");
  assert.deepEqual(await live.adoptViews(), []);
  second.write("c");
  await edits[2].undo();
  await edits[1].undo();
  await held.saveCustomDocument(handle, fake.token);
  await edits[1].redo();
  await held.saveCustomDocument(handle, fake.token);

  assert.deepEqual(notes, []);
  assert.equal(backups.size, 0);
  assert.deepEqual(
    calls.filter(call => !call.endsWith("dispose")),
    ["first shows ", "second shows a,b", "second shows a", "second saves a", "second shows a,b", "second saves a,b"]
  );
});
