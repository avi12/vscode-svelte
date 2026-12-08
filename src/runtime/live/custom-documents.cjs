// @ts-check
// The custom documents VS Code holds. VS Code keeps one document object per open file for as long as it is open, so
// it gets a stable handle, and the handle stands for the document of whichever generation opened it last. A document
// that was never edited is opened again by the new code. An edited one moves to the new code only when both providers
// agree on a handoff and every edit is data the new code can undo; otherwise it is kept as it is, since its unsaved
// changes and the undo history VS Code holds live in it.
"use strict";
const { createStore } = require("../swap/kernel.cjs");

/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("./handles/registry.cjs").OwningModule} Owner */
/** @typedef {Pick<import("./handles/registry.cjs").Handles, "keep" | "endOwner">} Owners */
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
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createCustomDocuments({ owners, onError, note = () => {}, store = createStore() }) {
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
      owners: []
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
      // What the old document started may be handed on, so its owners stay beside the new one
      const owner = newOwner();
      record.owners.push(owner);
      try {
        const state = within({
          record,
          task: () => from.handoff(previous)
        });
        const document = await within({
          record,
          task: () => to.adopt(record.handle.uri, state, token)
        });
        byReal.set(document, record);
        record.isAdopted = true;
        await disposeReplaced({
          record,
          previous: current,
          next: document,
          stale: []
        });
        return document;
      } catch (error) {
        onError(error);
        record.owners = record.owners.filter(each => each !== owner);
        end([owner]);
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
