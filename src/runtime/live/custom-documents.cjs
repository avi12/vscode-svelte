// @ts-check
// The custom documents VS Code holds. VS Code keeps one document object per open file for as long as it is open, so
// it gets a stable handle, and the handle stands for the document of whichever generation opened it last. A document
// that was never edited is opened again by the new code. An edited one moves to the new code only when both providers
// agree on a handoff and every edit is data the new code can undo; otherwise it is kept as it is, since its unsaved
// changes and the undo history VS Code holds live in it.
"use strict";
const { createStore } = require("../swap/kernel.cjs");

/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("vscode").CustomDocumentOpenContext} OpenContext */
/** @typedef {import("vscode").CustomReadonlyEditorProvider} Provider */
/** @typedef {import("vscode").CustomDocumentEditEvent | import("vscode").CustomDocumentContentChangeEvent} ChangeEvent */
/** @typedef {import("vscode").CustomDocumentEditEvent & { edit?: unknown }} EditEvent */
/** @typedef {import("#entrypoint/define.ts").HandoffCustomEditorProvider} HandoffProvider */
/**
 * @typedef {object} DocumentRecord
 * @property {CustomDocument} handle  What VS Code holds
 * @property {OpenContext} openContext  How VS Code asked to open it
 * @property {Provider | undefined} openedBy  The provider that opened `real`
 * @property {Promise<CustomDocument> | undefined} real  The extension's own document
 * @property {boolean} isEdited  Whether it holds changes no new generation can read back from the file
 * @property {boolean} isPortable  Whether every edit VS Code can undo is data another provider can apply
 * @property {boolean} isAdopting  Whether a handoff is under way
 * @property {boolean} isAdopted  Whether `real` was made from another document's handoff
 * @property {Provider | undefined} refusedBy  The provider the document was already found not to move to
 */

/** A document opened again reads the file: it has no backup and no untitled content. @type {OpenContext} */
const FROM_FILE = Object.freeze({
  backupId: undefined,
  untitledDocumentData: undefined
});

/**
 * @param {Provider} provider
 * @returns {provider is HandoffProvider}
 */
function canHandOff(provider) {
  const { handoffVersion, handoff, adopt, undoEdit, redoEdit } = /** @type {Partial<HandoffProvider>} */ (provider);
  const hasVersion = typeof handoffVersion === "number";
  return hasVersion && [handoff, adopt, undoEdit, redoEdit].every(member => typeof member === "function");
}

/**
 * Both providers when the record's edited document can move from one to the other.
 * @param {{ record: DocumentRecord, previous: Provider, next: Provider }} parts
 * @returns {{ from: HandoffProvider, to: HandoffProvider } | undefined}
 */
function handoffBetween({ record, previous, next }) {
  const canBothHandOff = canHandOff(previous) && canHandOff(next);
  if (!record.isPortable || !canBothHandOff) {
    return undefined;
  }

  return previous.handoffVersion === next.handoffVersion
    ? {
        from: previous,
        to: next
      }
    : undefined;
}

/**
 * @param {object} parts
 * @param {(error: unknown) => void} parts.onError  Told when a handoff or disposing a replaced document throws
 * @param {(line: string) => void} [parts.note]  Says what a swap left pending
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createCustomDocuments({ onError, note = () => {}, store = createStore() }) {
  const { byHandle, byReal } = store.state({
    name: "documents",
    create: () => ({
      byHandle: /** @type {WeakMap<CustomDocument, DocumentRecord>} */ (new WeakMap()),
      byReal: /** @type {WeakMap<CustomDocument, DocumentRecord>} */ (new WeakMap())
    })
  });
  const disposeReal = store.delegating({
    name: "documents.dispose",
    implementation: (/** @type {DocumentRecord} */ record) => record.real?.then(document => document.dispose())
  });
  const undo = store.delegating({
    name: "documents.undo",
    implementation: (/** @type {EditEvent} */ event) =>
      replay({
        event,
        own: () => event.undo(),
        handedOff: ({ provider, document }) => provider.undoEdit(document, event.edit)
      })
  });
  const redo = store.delegating({
    name: "documents.redo",
    implementation: (/** @type {EditEvent} */ event) =>
      replay({
        event,
        own: () => event.redo(),
        handedOff: ({ provider, document }) => provider.redoEdit(document, event.edit)
      })
  });

  /**
   * Undoes or redoes an edit: with the code that made it, unless its document has since been handed off, which leaves
   * that code's closures on a disposed document.
   * @param {object} parts
   * @param {EditEvent} parts.event
   * @param {() => void | Thenable<void>} parts.own
   * @param {(parts: { provider: HandoffProvider, document: CustomDocument }) => void | Thenable<void>} parts.handedOff
   */
  function replay({ event, own, handedOff }) {
    const record = byReal.get(event.document);
    const isMoved = "edit" in event && (record?.isAdopting || record?.isAdopted);
    if (!record || !isMoved) {
      return own();
    }

    return record.real?.then(document =>
      record.isAdopted
        ? handedOff({
            provider: /** @type {HandoffProvider} */ (record.openedBy),
            document
          })
        : own()
    );
  }

  /** @param {{ uri: import("vscode").Uri, openContext: OpenContext }} parts */
  function add({ uri, openContext }) {
    /** @type {DocumentRecord} */
    const record = {
      handle: {
        uri,
        dispose: () => undefined
      },
      openContext,
      openedBy: undefined,
      real: undefined,
      isEdited: openContext.backupId !== undefined || openContext.untitledDocumentData !== undefined,
      isPortable: true,
      isAdopting: false,
      isAdopted: false,
      refusedBy: undefined
    };
    record.handle.dispose = disposeReal(record);
    byHandle.set(record.handle, record);
    return record;
  }

  /** @param {CustomDocument} handle */
  function recordOf(handle) {
    const record = byHandle.get(handle);
    if (record === undefined) {
      throw new Error(`No custom document is open for ${handle.uri}`);
    }

    return record;
  }

  /** Leaves the document on the code that has it, saying so once per new provider. */
  function keepFrom(/** @type {{ record: DocumentRecord, provider: Provider }} */ { record, provider }) {
    record.refusedBy = provider;
    note(`Pending: ${record.handle.uri} has edits, so its document keeps the old code until you close it`);
  }

  /**
   * Moves an edited document to `provider`; on a failure the old document stays, untouched.
   * @param {object} parts
   * @param {DocumentRecord} parts.record
   * @param {{ from: HandoffProvider, to: HandoffProvider }} parts.handoff
   * @param {import("vscode").CancellationToken} parts.token
   */
  function moveDocument({ record, handoff: { from, to }, token }) {
    const current = /** @type {Promise<CustomDocument>} */ (record.real);

    async function move() {
      const previous = await current;
      try {
        const state = from.handoff(previous);
        const document = await to.adopt(record.handle.uri, state, token);
        byReal.set(document, record);
        record.isAdopted = true;
        await disposeReplaced({
          previous: current,
          next: document
        });
        return document;
      } catch (error) {
        onError(error);
        record.openedBy = from;
        record.real = current;
        keepFrom({
          record,
          provider: to
        });
        return previous;
      } finally {
        record.isAdopting = false;
      }
    }

    record.isAdopting = true;
    record.openedBy = to;
    record.real = move();
    return record.real;
  }

  /**
   * The document `provider` works on: one it opened or adopted, unless the record's is edited and cannot move.
   * @param {{ record: DocumentRecord, provider: Provider, token: import("vscode").CancellationToken }} parts
   * @returns {Promise<CustomDocument>}
   */
  function documentFor({ record, provider, token }) {
    const { real: current, openedBy } = record;
    if (current !== undefined) {
      const isSettled = openedBy === provider || (record.isEdited && record.refusedBy === provider);
      if (isSettled) {
        return current;
      }

      if (record.isEdited) {
        const handoff = handoffBetween({
          record,
          previous: /** @type {Provider} */ (openedBy),
          next: provider
        });
        if (handoff) {
          return moveDocument({
            record,
            handoff,
            token
          });
        }

        keepFrom({
          record,
          provider
        });
        return current;
      }
    }

    const openContext = current === undefined ? record.openContext : FROM_FILE;

    async function open() {
      /** @type {CustomDocument} */
      let document;
      try {
        // Through a promise, so even a synchronous throw lands after `record.real` is assigned
        document = await new Promise(resolve =>
          resolve(provider.openCustomDocument(record.handle.uri, openContext, token))
        );
      } catch (error) {
        record.openedBy = openedBy;
        record.real = current;
        throw error;
      }

      byReal.set(document, record);
      await disposeReplaced({
        previous: current,
        next: document
      });
      return document;
    }

    record.openedBy = provider;
    record.real = open();
    return record.real;
  }

  /** @param {{ previous: Promise<CustomDocument> | undefined, next: CustomDocument }} parts */
  async function disposeReplaced({ previous, next }) {
    try {
      const replaced = await previous;
      if (replaced !== next) {
        replaced?.dispose();
      }
    } catch (error) {
      onError(error);
    }
  }

  /**
   * A provider's change event as VS Code must see it, naming the handle; `undefined` for a document it does not know.
   * @param {ChangeEvent} event
   * @returns {ChangeEvent | undefined}
   */
  function changeOf(event) {
    const record = byReal.get(event.document);
    if (record === undefined) {
      return undefined;
    }

    record.isEdited = true;
    const { handle: document } = record;
    if (!("undo" in event)) {
      return { document };
    }

    record.isPortable &&= "edit" in event;
    const { label } = event;
    return {
      document,
      ...(label !== undefined && {
        label
      }),
      undo: undo(event),
      redo: redo(event)
    };
  }

  return {
    add,
    recordOf,
    documentFor,
    changeOf
  };
}

module.exports = { createCustomDocuments };
