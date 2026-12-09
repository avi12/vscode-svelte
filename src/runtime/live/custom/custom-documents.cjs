// @ts-check
// The custom documents VS Code holds. VS Code keeps one document object per open file for as long as it is open, so
// it gets a stable handle, and the handle stands for the document of whichever generation opened it last. A document
// that was never edited is opened again by the new code. An edited one moves by the handoff both providers agree on,
// when every edit is data the new code can undo, or else through its backup (`document-restore.cjs`); it is kept as it
// is only when neither can carry its unsaved changes.
"use strict";
const { createStore } = require("../../swap/kernel.cjs");
const { found, Missing, missing } = require("./outcome.cjs");
const { canRestore, createRestorer, handoffBetween } = require("./document-restore.cjs");

/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("../handles/registry.cjs").OwningModule} Owner */
/** @typedef {Pick<import("../handles/registry.cjs").Handles, "keep" | "endOwner">} Owners */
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
 * @property {Owner[]} owners  Own what the document's code starts; the last one is the newest code's
 * @property {Map<CustomDocument, any>} openers  The provider of each document opened
 * @property {Set<CustomDocument>} authored  The documents the undo history runs
 * @property {Set<CustomDocument>} shadows  Replaced documents kept open for the history
 */

/** A document opened again reads the file: it has no backup and no untitled content. @type {OpenContext} */
const FROM_FILE = Object.freeze({
  backupId: undefined,
  untitledDocumentData: undefined
});

/** @returns {Owner} */
function newOwner() {
  return {
    key: "document",
    file: "document"
  };
}

/**
 * @param {object} parts
 * @param {Owners} parts.owners  Keeps what a document starts for as long as it is held
 * @param {(error: unknown) => void} parts.onError  Told when a handoff or disposing a replaced document throws
 * @param {(line: string) => void} [parts.note]  Says what a swap left pending
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 * @param {import("./document-restore.cjs").Destination} [parts.destination]  Where a backup may be written
 * @param {(record: DocumentRecord) => unknown} [parts.onReplaced]  The shown document was opened again
 */
function createCustomDocuments(parts) {
  const { owners, onError, note = () => {}, store = createStore() } = parts;
  const { destination = () => undefined, onReplaced = () => {} } = parts;
  const { byHandle, byReal } = store.state({
    name: "documents",
    create: () => ({
      byHandle: /** @type {WeakMap<CustomDocument, DocumentRecord>} */ (new WeakMap()),
      byReal: /** @type {WeakMap<CustomDocument, DocumentRecord>} */ (new WeakMap())
    })
  });
  const disposeReal = store.delegating({
    name: "documents.dispose",
    async implementation(/** @type {DocumentRecord} */ record) {
      try {
        const document = await record.real;
        document?.dispose();
        for (const shadow of record.shadows) {
          shadow.dispose();
        }
      } finally {
        end(record.owners.splice(0));
      }
    }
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

  const { restore, replayRestored, moveDocument } = createRestorer({
    byReal,
    destination,
    onError,
    onReplaced,
    within,
    newOwner,
    end,
    keepFrom,
    disposeReplaced
  });

  /** @param {Owner[]} ended */
  function end(ended) {
    for (const owner of ended) {
      owners.endOwner(owner);
    }
  }

  /**
   * Runs `task`, a call into the document's code, so that what it starts lasts as long as the document.
   * @template T
   * @param {{ record: DocumentRecord, task: () => T }} parts
   * @returns {T}
   */
  function within({ record, task }) {
    const owner = record.owners.at(-1);
    return owner
      ? /** @type {T} */ (
          owners.keep({
            owner,
            task
          })
        )
      : task();
  }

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
    if (!record) {
      return own();
    }

    const isRestorable = !isMoved && record.openers.size > 1;
    if (isRestorable) {
      return replayRestored({
        record,
        source: event.document,
        own
      });
    }

    if (!isMoved) {
      return within({
        record,
        task: own
      });
    }

    return record.real?.then(document =>
      within({
        record,
        task: () =>
          record.isAdopted
            ? handedOff({
                provider: /** @type {HandoffProvider} */ (record.openedBy),
                document
              })
            : own()
      })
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
      refusedBy: undefined,
      owners: [],
      openers: new Map(),
      authored: new Set(),
      shadows: new Set()
    };
    record.handle.dispose = disposeReal(record);
    byHandle.set(record.handle, record);
    return record;
  }

  /**
   * @param {CustomDocument} handle
   * @returns {import("./outcome.cjs").Outcome<DocumentRecord>}
   */
  function recordOf(handle) {
    const record = byHandle.get(handle);
    if (record === undefined) {
      return missing({
        reason: Missing.DOCUMENT,
        uri: handle.uri
      });
    }

    return found(record);
  }

  /** Leaves the document on the code that has it, saying so once per new provider. */
  function keepFrom(/** @type {{ record: DocumentRecord, provider: Provider }} */ { record, provider }) {
    record.refusedBy = provider;
    note(`Pending: ${record.handle.uri} has edits, so its document keeps the old code until you close it`);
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

        const isRestorable = canRestore({
          previous: openedBy,
          next: provider,
          destination
        });
        if (isRestorable) {
          return restore({
            record,
            source: undefined,
            provider,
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
      const stale = record.owners;
      const owner = newOwner();
      record.owners = [owner];
      try {
        // Through a promise, so even a synchronous throw lands after `record.real` is assigned
        document = await new Promise(resolve =>
          resolve(
            within({
              record,
              task: () => provider.openCustomDocument(record.handle.uri, openContext, token)
            })
          )
        );
      } catch (error) {
        record.owners = stale;
        end([owner]);
        record.openedBy = openedBy;
        record.real = current;
        throw error;
      }

      byReal.set(document, record);
      record.openers.set(document, provider);
      await disposeReplaced({
        record,
        previous: current,
        next: document,
        stale
      });
      return document;
    }

    record.openedBy = provider;
    record.real = open();
    return record.real;
  }

  /**
   * Disposes the document `next` took the place of, and ends what only that one had started.
   * @param {object} parts
   * @param {DocumentRecord} parts.record
   * @param {Promise<CustomDocument> | undefined} parts.previous
   * @param {CustomDocument} parts.next
   * @param {Owner[]} parts.stale
   */
  async function disposeReplaced({ record, previous, next, stale }) {
    try {
      const replaced = await previous;
      if (replaced === next) {
        record.owners.unshift(...stale);
        return;
      }

      replaced?.dispose();
      end(stale);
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

    record.authored.add(event.document);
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
    changeOf,
    within
  };
}

module.exports = { createCustomDocuments };
