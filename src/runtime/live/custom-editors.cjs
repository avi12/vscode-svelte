// @ts-check
// Custom editors, kept like views: VS Code holds one stand-in provider per view type, which forwards to the running
// generation's provider.
"use strict";
const { createCustomDocuments } = require("./custom-documents.cjs");
const { NEVER_CANCELLED } = require("./surfaces.cjs");

/** @typedef {import("vscode").CustomTextEditorProvider} TextProvider */
/** @typedef {import("vscode").CustomReadonlyEditorProvider} ReadonlyProvider */
/** @typedef {import("vscode").CustomEditorProvider} EditableProvider */
/** @typedef {TextProvider | ReadonlyProvider | EditableProvider} Provider */
/** @typedef {Parameters<typeof import("vscode").window.registerCustomEditorProvider>[2]} EditorOptions */
/** @typedef {import("./disposables.cjs").Disposable} Disposable */
/** @typedef {(viewType: string, provider: any, options?: EditorOptions) => Disposable} Register */
/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("vscode").CancellationToken} Token */
/** @typedef {import("./surfaces.cjs").Surfaces} Surfaces */
/** @typedef {ReturnType<typeof createCustomDocuments>} Documents */
/** @typedef {import("vscode").EventEmitter<any>} ChangeEmitter */
/**
 * @template P
 * @typedef {import("./surfaces.cjs").KeptType<P>} KeptType
 */

/** The provider shapes, which VS Code tells apart at registration and treats differently from then on. */
const EditorKind = Object.freeze(
  /** @type {const} */ ({
    TEXT: "text",
    READONLY: "readonly",
    EDITABLE: "editable"
  })
);
/** @typedef {(typeof EditorKind)[keyof typeof EditorKind]} EditorKind */

/** @param {Provider} provider */
function kindOf(provider) {
  if ("resolveCustomTextEditor" in provider) {
    return EditorKind.TEXT;
  }

  return "onDidChangeCustomDocument" in provider ? EditorKind.EDITABLE : EditorKind.READONLY;
}

/**
 * The live `window.registerCustomEditorProvider`.
 * @param {object} parts
 * @param {object} parts.vscode  The real module's parts this uses
 * @param {{ registerCustomEditorProvider: Register }} parts.vscode.window
 * @param {new () => ChangeEmitter} parts.vscode.EventEmitter
 * @param {import("./generation.cjs").Generation} parts.generation
 * @param {Surfaces} parts.surfaces
 */
function createCustomEditorRegistrar({ vscode, generation, surfaces }) {
  /** @type {unknown[]} */
  let errors = [];
  const documents = createCustomDocuments({ onError: error => errors.push(error) });
  /** @type {Map<string, { kind: EditorKind, kept: KeptType<any>, changes: ChangeEmitter | undefined }>} */
  const viewTypes = new Map();

  /**
   * @param {{ viewType: string, kind: EditorKind, options: EditorOptions }} parts
   */
  function keepViewType({ viewType, kind, options }) {
    const changes = kind === EditorKind.EDITABLE ? new vscode.EventEmitter() : undefined;
    const kept = surfaces.keep(type => {
      const standIn =
        kind === EditorKind.TEXT
          ? textStandIn({
              kept: type,
              surfaces
            })
          : documentStandIn({
              kept: type,
              surfaces,
              documents,
              changes
            });
      const registration = vscode.window.registerCustomEditorProvider(viewType, standIn, options);
      return changes === undefined ? [registration] : [registration, changes];
    });
    const entry = {
      kind,
      kept,
      changes
    };
    viewTypes.set(viewType, entry);
    return entry;
  }

  /** @returns {unknown[]} What went wrong since the last call */
  function takeErrors() {
    const taken = errors;
    errors = [];
    return taken;
  }

  return {
    /**
     * Registers a view type with VS Code once for the loader's lifetime; each generation rebinds the provider the
     * registration forwards to. The options are the first registration's. A provider of another kind registers the view
     * type afresh, since VS Code fixes the kind at registration.
     * @param {string} viewType
     * @param {any} provider
     * @param {EditorOptions} [options]
     */
    register(viewType, provider, options) {
      const kind = kindOf(provider);
      let entry = viewTypes.get(viewType);
      if (entry !== undefined && entry.kind !== kind) {
        errors.push(...surfaces.retire(entry.kept));
        entry = undefined;
      }

      entry ??= keepViewType({
        viewType,
        kind,
        options
      });
      const binding = surfaces.bind({
        kept: entry.kept,
        provider
      });
      const { changes } = entry;
      if (changes !== undefined) {
        generation.track(
          provider.onDidChangeCustomDocument(
            /** @param {import("./custom-documents.cjs").ChangeEvent} event */ event => {
              const change = documents.changeOf(event);
              if (change !== undefined) {
                changes.fire(change);
              }
            }
          )
        );
      }

      return binding;
    },
    takeErrors
  };
}

/**
 * The provider VS Code holds for a text editor: VS Code owns the document, so only the webview moves.
 * @param {{ kept: KeptType<TextProvider>, surfaces: Surfaces }} parts
 * @returns {TextProvider}
 */
function textStandIn({ kept, surfaces }) {
  return {
    resolveCustomTextEditor: (document, panel, token) =>
      surfaces.open({
        kept,
        real: panel,
        first: ({ provider, wrapped }) => provider.resolveCustomTextEditor(document, wrapped, token),
        again: ({ provider, wrapped }) => provider.resolveCustomTextEditor(document, wrapped, NEVER_CANCELLED)
      })
  };
}

/**
 * The provider VS Code holds for an editor with its own documents; with `changes` it can also save them.
 * @param {object} parts
 * @param {KeptType<any>} parts.kept
 * @param {Surfaces} parts.surfaces
 * @param {Documents} parts.documents
 * @param {ChangeEmitter | undefined} parts.changes
 */
function documentStandIn({ kept, surfaces, documents, changes }) {
  /**
   * Runs `call` with the running provider and its document for `handle`.
   * @template T
   * @param {object} parts
   * @param {CustomDocument} parts.handle
   * @param {Token} parts.token
   * @param {(parts: { provider: EditableProvider, document: CustomDocument }) => T | PromiseLike<T>} parts.call
   */
  async function onDocument({ handle, token, call }) {
    const { provider } = kept;
    if (provider === undefined) {
      throw new Error(`The extension's new version has no editor for ${handle.uri} yet`);
    }

    const document = await documents.documentFor({
      record: documents.recordOf(handle),
      provider,
      token
    });
    return call({
      provider,
      document
    });
  }

  /** @type {ReadonlyProvider} */
  const readonly = {
    async openCustomDocument(uri, openContext, token) {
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
    },
    resolveCustomEditor(handle, panel, token) {
      const record = documents.recordOf(handle);

      /** @param {Token} resolveToken */
      function resolveWith(resolveToken) {
        /** @param {{ provider: ReadonlyProvider, wrapped: import("vscode").WebviewPanel }} parts */
        async function resolve({ provider, wrapped }) {
          const document = await documents.documentFor({
            record,
            provider,
            token: resolveToken
          });
          await provider.resolveCustomEditor(document, wrapped, resolveToken);
        }
        return resolve;
      }

      return surfaces.open({
        kept,
        real: panel,
        first: resolveWith(token),
        again: resolveWith(NEVER_CANCELLED)
      });
    }
  };
  if (changes === undefined) {
    return readonly;
  }

  /** @type {EditableProvider} */
  const editable = {
    ...readonly,
    onDidChangeCustomDocument: changes.event,
    saveCustomDocument: (handle, token) =>
      onDocument({
        handle,
        token,
        call: ({ provider, document }) => provider.saveCustomDocument(document, token)
      }),
    saveCustomDocumentAs: (handle, destination, token) =>
      onDocument({
        handle,
        token,
        call: ({ provider, document }) => provider.saveCustomDocumentAs(document, destination, token)
      }),
    revertCustomDocument: (handle, token) =>
      onDocument({
        handle,
        token,
        call: ({ provider, document }) => provider.revertCustomDocument(document, token)
      }),
    backupCustomDocument: (handle, context, token) =>
      onDocument({
        handle,
        token,
        call: ({ provider, document }) => provider.backupCustomDocument(document, context, token)
      })
  };
  return editable;
}

module.exports = { createCustomEditorRegistrar };
