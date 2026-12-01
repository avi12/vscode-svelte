// @ts-check
// The custom documents VS Code holds. VS Code keeps one document object per open file for as long as it is open, so
// it gets a stable handle, and the handle stands for the document of whichever generation opened it last. A document
// that was never edited is opened again by the new code; an edited one is kept as it is, since its unsaved changes and
// the undo history VS Code holds live in it.
"use strict";

/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("vscode").CustomDocumentOpenContext} OpenContext */
/** @typedef {import("vscode").CustomReadonlyEditorProvider} Provider */
/** @typedef {import("vscode").CustomDocumentEditEvent | import("vscode").CustomDocumentContentChangeEvent} ChangeEvent */
/**
 * @typedef {object} DocumentRecord
 * @property {CustomDocument} handle  What VS Code holds
 * @property {OpenContext} openContext  How VS Code asked to open it
 * @property {Provider | undefined} openedBy  The provider that opened `real`
 * @property {Promise<CustomDocument> | undefined} real  The extension's own document
 * @property {boolean} isEdited  Whether it holds changes no new generation can read back from the file
 */

/** A document opened again reads the file: it has no backup and no untitled content. @type {OpenContext} */
const FROM_FILE = Object.freeze({
  backupId: undefined,
  untitledDocumentData: undefined
});

/** @param {{ onError: (error: unknown) => void }} parts  Told when disposing a replaced document throws */
function createCustomDocuments({ onError }) {
  /** @type {WeakMap<CustomDocument, DocumentRecord>} */
  const byHandle = new WeakMap();
  /** @type {WeakMap<CustomDocument, DocumentRecord>} */
  const byReal = new WeakMap();

  /** @param {{ uri: import("vscode").Uri, openContext: OpenContext }} parts */
  function add({ uri, openContext }) {
    /** @type {DocumentRecord} */
    const record = {
      handle: {
        uri,
        dispose: () => record.real?.then(document => document.dispose())
      },
      openContext,
      openedBy: undefined,
      real: undefined,
      isEdited: openContext.backupId !== undefined || openContext.untitledDocumentData !== undefined
    };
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

  /**
   * The document `provider` works on: one it opened, unless the record's is edited.
   * @param {{ record: DocumentRecord, provider: Provider, token: import("vscode").CancellationToken }} parts
   * @returns {Promise<CustomDocument>}
   */
  function documentFor({ record, provider, token }) {
    const { real: current, openedBy } = record;
    const isUsable = current !== undefined && (openedBy === provider || record.isEdited);
    if (isUsable) {
      return current;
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

    const { label } = event;
    return {
      document,
      ...(label !== undefined && {
        label
      }),
      undo: () => event.undo(),
      redo: () => event.redo()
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
