import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import type { HandoffCustomEditorProvider, HandoffEditEvent } from "#entrypoint/define.ts";
import { createLiveApi } from "#runtime/live-api.cjs";
import { createEventEmitter, createFakeVscode, createPanel, fakeUri } from "#testing/runtime/fake-vscode.ts";

const VIEW_TYPE = "sample.editor";
const PAGE_SHELL = "<!doctype html><div id=app></div>";

/** A drawing: its unsaved strokes are the document's state. */
interface Drawing extends vscode.CustomDocument {
  readonly owner: string;
  strokes: string[];
}

type HandoffProvider = HandoffCustomEditorProvider<Drawing, string[], string>;

interface Stroke {
  document: Drawing;
  stroke: string;
}

interface Parts {
  name: string;
  calls: string[];
  handoffVersion?: number | undefined;
  failing?: "handoff" | "adopt";
  isAsync?: boolean;
}

function drawingProvider({ name, calls, handoffVersion, failing, isAsync = false }: Parts) {
  const changes = createEventEmitter<
    vscode.CustomDocumentEditEvent<Drawing> & Partial<HandoffEditEvent<Drawing, string>>
  >();
  const documents: Drawing[] = [];

  function create({ uri, strokes }: { uri: vscode.Uri; strokes: string[] }) {
    const document: Drawing = {
      uri,
      owner: name,
      strokes,
      dispose: () => calls.push(`${name} dispose`)
    };
    documents.push(document);
    return document;
  }

  function undoStroke({ document, stroke }: Stroke) {
    calls.push(`${name} undo ${stroke} on ${document.owner}`);
    document.strokes = document.strokes.filter(each => each !== stroke);
  }

  function redoStroke({ document, stroke }: Stroke) {
    calls.push(`${name} redo ${stroke} on ${document.owner}`);
    document.strokes.push(stroke);
  }

  const provider: HandoffProvider | vscode.CustomEditorProvider<Drawing> = {
    ...(handoffVersion !== undefined && {
      handoffVersion
    }),
    handoff(document) {
      assert.notEqual(failing, "handoff", "handoff failed");
      return [...document.strokes];
    },
    adopt(uri, strokes) {
      assert.notEqual(failing, "adopt", "adopt failed");
      calls.push(`${name} adopt`);
      const document = create({
        uri,
        strokes
      });
      return isAsync ? Promise.resolve(document) : document;
    },
    undoEdit: (document: Drawing, stroke: string) =>
      undoStroke({
        document,
        stroke
      }),
    redoEdit: (document: Drawing, stroke: string) =>
      redoStroke({
        document,
        stroke
      }),
    onDidChangeCustomDocument: changes.event,
    openCustomDocument: uri =>
      create({
        uri,
        strokes: []
      }),
    resolveCustomEditor(document, panel) {
      panel.webview.html = PAGE_SHELL;
      calls.push(`${name} resolve ${document.owner}`);
    },
    async saveCustomDocument(document) {
      calls.push(`${name} save ${document.owner} ${document.strokes.join()}`);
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

  /** Draws a stroke on the newest document, as the page would; `isData` fires it as data another code can undo. */
  function draw({ stroke, isData = true }: { stroke: string; isData?: boolean }) {
    const document = documents.at(-1);
    assert.ok(document);
    document.strokes.push(stroke);
    changes.fire({
      document,
      ...(isData && {
        edit: stroke
      }),
      undo: () =>
        undoStroke({
          document,
          stroke
        }),
      redo: () =>
        redoStroke({
          document,
          stroke
        })
    });
  }

  return {
    provider,
    documents,
    draw
  };
}

function isEdit(event: object): event is vscode.CustomDocumentEditEvent {
  return "undo" in event;
}

async function setUp(first: Omit<Parts, "name" | "calls">) {
  const fake = createFakeVscode();
  const notes: string[] = [];
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap",
    note: line => notes.push(line)
  });
  const calls: string[] = [];

  function register(parts: Omit<Parts, "calls">) {
    const generation = drawingProvider({
      calls,
      ...parts
    });
    live.api.window.registerCustomEditorProvider(VIEW_TYPE, generation.provider);
    return generation;
  }

  const old = register({
    name: "old",
    ...first
  });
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
  const panel = createPanel();
  await held.resolveCustomEditor(handle, panel.asPanel(), fake.token);

  /** Swaps in a new generation; returns it with what failed to move. */
  async function swap(parts: Omit<Parts, "calls">) {
    live.disposeGeneration();
    const generation = register(parts);
    const errors = await live.adoptViews();
    return {
      ...generation,
      errors
    };
  }

  return {
    old,
    swap,
    calls,
    notes,
    edits,
    panel,
    save: () => held.saveCustomDocument(handle, fake.token)
  };
}

for (const isAsync of [false, true]) {
  test(`an edited document moves to the new code with its changes and undo history (async: ${isAsync})`, async () => {
    const { old, swap, calls, notes, edits, panel, save } = await setUp({ handoffVersion: 1 });
    old.draw({ stroke: "line" });
    old.draw({ stroke: "circle" });

    const next = await swap({
      name: "new",
      handoffVersion: 1,
      isAsync
    });
    await edits[1]?.undo();
    next.draw({ stroke: "square" });
    await edits[2]?.undo();
    await edits[1]?.redo();
    await save();

    assert.deepEqual(next.errors, []);
    assert.deepEqual(notes, []);
    assert.equal(panel.webview.htmlLoads, 1);
    assert.deepEqual(calls.slice(1), [
      "new adopt",
      "old dispose",
      "new resolve new",
      "new undo circle on new",
      "new undo square on new",
      "new redo circle on new",
      "new save new line,circle"
    ]);
  });
}

test("a document that moved once moves again, its first edit still undone by the newest code", async () => {
  const { old, swap, calls, edits } = await setUp({ handoffVersion: 1 });
  old.draw({ stroke: "line" });
  await swap({
    name: "second",
    handoffVersion: 1
  });
  await swap({
    name: "third",
    handoffVersion: 1
  });
  await edits[0]?.undo();

  assert.equal(calls.at(-1), "third undo line on third");
});

const kept: Record<string, KeptCase> = {
  "the new code has no handoff": {
    next: {}
  },
  "the versions differ": {
    next: {
      handoffVersion: 2
    }
  },
  "an edit is not data": {
    next: {
      handoffVersion: 1
    },
    isData: false
  },
  "handing off throws": {
    first: {
      handoffVersion: 1,
      failing: "handoff"
    },
    next: {
      handoffVersion: 1
    },
    failure: /handoff failed/
  },
  "adopting throws": {
    next: {
      handoffVersion: 1,
      failing: "adopt"
    },
    failure: /adopt failed/
  }
};

for (const [reason, parts] of Object.entries(kept)) {
  test(`an edited document keeps the old code when ${reason}`, async () => {
    const { first = { handoffVersion: 1 }, next, isData, failure } = parts;
    const { old, swap, calls, notes, edits, save } = await setUp(first);
    old.draw({
      stroke: "line",
      isData: isData ?? true
    });

    const fresh = await swap({
      name: "new",
      ...next
    });
    await edits[0]?.undo();
    await save();

    assert.equal(fresh.errors.length, failure ? 1 : 0);

    if (failure) {
      assert.match(String(fresh.errors[0]), failure);
    }

    assert.equal(notes.length, 1);
    assert.match(notes[0] ?? "", /^Pending: .* has edits/);
    assert.deepEqual(calls.slice(1), ["new resolve old", "old undo line on old", "new save old "]);
  });
}

interface KeptCase {
  first?: Omit<Parts, "name" | "calls">;
  next: Omit<Parts, "name" | "calls">;
  isData?: boolean;
  failure?: RegExp;
}
