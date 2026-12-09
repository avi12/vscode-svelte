// @ts-check
// The providers VS Code holds for custom editors, which forward to the running generation's.
"use strict";
const { found, Missing, missing, orThrow } = require("../custom/outcome.cjs");

/** @typedef {import("vscode").CustomTextEditorProvider} TextProvider */
/** @typedef {import("vscode").CustomReadonlyEditorProvider} ReadonlyProvider */
/** @typedef {import("vscode").CustomEditorProvider} EditableProvider */
/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("vscode").CancellationToken} Token */
/** @typedef {import("../surfaces.cjs").Surfaces} Surfaces */
/** @typedef {ReturnType<typeof import("../custom/custom-documents.cjs").createCustomDocuments>} Documents */
/** @typedef {import("vscode").EventEmitter<any>} ChangeEmitter */
/** @typedef {import("../../swap/kernel.cjs").Store} Store */
/**
 * @template P
 * @typedef {import("../surfaces.cjs").KeptType<P>} KeptType
 */

/** Names how each stand-in's webview is resolved. */
const Resolver = Object.freeze(
  /** @type {const} */ ({
    TEXT: "textEditor",
    DOCUMENT: "documentEditor"
  })
);

/**
 * The provider VS Code holds for a text editor: VS Code owns the document, so only the webview moves.
 * @param {{ surfaces: Surfaces, store: Store }} parts
 */
function textStandIns({ surfaces, store }) {
  surfaces.resolving({
    resolver: Resolver.TEXT,
    resolve: ({ provider, wrapped, request, token }) => provider.resolveCustomTextEditor(request, wrapped, token)
  });
  const resolve = store.delegating({
    name: "editors.text.resolve",
    implementation: (
      /** @type {KeptType<TextProvider>} */ kept,
      /** @type {import("vscode").TextDocument} */ document,
      /** @type {import("vscode").WebviewPanel} */ panel,
      /** @type {Token} */ token
    ) =>
      surfaces.open({
        kept,
        real: panel,
        resolver: Resolver.TEXT,
        request: document,
        token
      })
  });
  /**
   * @param {KeptType<TextProvider>} kept
   * @returns {TextProvider}
   */
  return kept => ({ resolveCustomTextEditor: resolve(kept) });
}

/**
 * The providers VS Code holds for editors with their own documents; with `changes` one can also save them.
 * @param {object} parts
 * @param {Surfaces} parts.surfaces
 * @param {Documents} parts.documents
 * @param {Store} parts.store
 */
function documentStandIns({ surfaces, documents, store }) {
  /**
   * Runs `call` with the running provider and its document for `handle`, or says why it cannot.
   * @template T
   * @param {object} parts
   * @param {KeptType<any>} parts.kept
   * @param {CustomDocument} parts.handle
   * @param {Token} parts.token
   * @param {(parts: { provider: EditableProvider, document: CustomDocument }) => T | PromiseLike<T>} parts.call
   */
  async function onDocument({ kept, handle, token, call }) {
    const { provider } = kept;
    if (provider === undefined) {
      return missing({
        reason: Missing.EDITOR,
        uri: handle.uri
      });
    }

    const lookup = documents.recordOf(handle);
    if (!lookup.ok) {
      return lookup;
    }

    const record = lookup.value;
    const document = await documents.documentFor({
      record,
      provider,
      token
    });
    return found(
      await documents.within({
        record,
        task: () =>
          call({
            provider,
            document
          })
      })
    );
  }

  surfaces.resolving({
    resolver: Resolver.DOCUMENT,
    async resolve({ provider, wrapped, request, token }) {
      const document = await documents.documentFor({
        record: request,
        provider,
        token
      });
      await provider.resolveCustomEditor(document, wrapped, token);
    }
  });

  const openDocument = store.delegating({
    name: "editors.document.open",
    async implementation(
      /** @type {KeptType<any>} */ kept,
      /** @type {import("vscode").Uri} */ uri,
      /** @type {import("vscode").CustomDocumentOpenContext} */ openContext,
      /** @type {Token} */ token
    ) {
      const record = documents.add({
        uri,
        openContext
      });
      // With no provider (between generations) the next one opens it
      if (kept.provider !== undefined) {
        await documents.documentFor({
          record,
          provider: kept.provider,
          token
        });
      }

      return record.handle;
    }
  });
  const resolveEditor = store.delegating({
    name: "editors.document.resolve",
    implementation: (
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {import("vscode").WebviewPanel} */ panel,
      /** @type {Token} */ token
    ) =>
      surfaces.open({
        kept,
        real: panel,
        resolver: Resolver.DOCUMENT,
        request: orThrow(documents.recordOf(handle)),
        token
      })
  });
  const save = store.delegating({
    name: "editors.document.save",
    async implementation(
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {Token} */ token
    ) {
      return orThrow(
        await onDocument({
          kept,
          handle,
          token,
          call: ({ provider, document }) => provider.saveCustomDocument(document, token)
        })
      );
    }
  });
  const saveAs = store.delegating({
    name: "editors.document.saveAs",
    async implementation(
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {import("vscode").Uri} */ destination,
      /** @type {Token} */ token
    ) {
      return orThrow(
        await onDocument({
          kept,
          handle,
          token,
          call: ({ provider, document }) => provider.saveCustomDocumentAs(document, destination, token)
        })
      );
    }
  });
  const revert = store.delegating({
    name: "editors.document.revert",
    async implementation(
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {Token} */ token
    ) {
      return orThrow(
        await onDocument({
          kept,
          handle,
          token,
          call: ({ provider, document }) => provider.revertCustomDocument(document, token)
        })
      );
    }
  });
  const backup = store.delegating({
    name: "editors.document.backup",
    async implementation(
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {import("vscode").CustomDocumentBackupContext} */ context,
      /** @type {Token} */ token
    ) {
      return orThrow(
        await onDocument({
          kept,
          handle,
          token,
          call: ({ provider, document }) => provider.backupCustomDocument(document, context, token)
        })
      );
    }
  });

  /**
   * @param {{ kept: KeptType<any>, changes: ChangeEmitter | undefined }} parts
   * @returns {ReadonlyProvider | EditableProvider}
   */
  return ({ kept, changes }) => {
    /** @type {ReadonlyProvider} */
    const readonly = {
      openCustomDocument: openDocument(kept),
      resolveCustomEditor: resolveEditor(kept)
    };
    if (changes === undefined) {
      return readonly;
    }

    /** @type {EditableProvider} */
    const editable = {
      ...readonly,
      onDidChangeCustomDocument: changes.event,
      saveCustomDocument: save(kept),
      saveCustomDocumentAs: saveAs(kept),
      revertCustomDocument: revert(kept),
      backupCustomDocument: backup(kept)
    };
    return editable;
  };
}

module.exports = {
  documentStandIns,
  textStandIns
};
