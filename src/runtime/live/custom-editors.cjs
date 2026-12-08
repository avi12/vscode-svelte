// @ts-check
// Custom editors, kept like views: VS Code holds one stand-in provider per view type, which forwards to the running
// generation's provider.
"use strict";
const { createStore } = require("../swap/kernel.cjs");
const { createCustomDocuments } = require("./custom-documents.cjs");
const { createRegistration } = require("./webviews/registration-options.cjs");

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
/** @typedef {import("../swap/kernel.cjs").Store} Store */
/**
 * @template P
 * @typedef {import("./surfaces.cjs").KeptType<P>} KeptType
 */
/**
 * @typedef {object} EditorType A view type as it is registered.
 * @property {EditorKind} kind  The provider's shape
 * @property {KeptType<any>} kept  Its webviews and bound provider
 * @property {ChangeEmitter | undefined} changes  What an editable one reports edits on
 * @property {import("./webviews/registration-options.cjs").Registration} registration  The one VS Code holds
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

/** Names how each stand-in's webview is resolved. */
const Resolver = Object.freeze(
  /** @type {const} */ ({
    TEXT: "textEditor",
    DOCUMENT: "documentEditor"
  })
);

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
 * @param {import("./webviews/registration-options.cjs").RegistrationOptions} parts.registrations
 * @param {import("./custom-documents.cjs").Owners} parts.owners  Keeps what a custom document starts
 * @param {(line: string) => void} [parts.note]  Says what a swap left pending
 * @param {Store} [parts.store]
 */
function createCustomEditorRegistrar(parts) {
  const { vscode, generation, surfaces, registrations, owners, note, store = createStore() } = parts;
  const state = store.state({
    name: "editors",
    create: () => ({
      errors: /** @type {unknown[]} */ ([]),
      viewTypes: /** @type {Map<string, EditorType>} */ (new Map())
    })
  });
  const { viewTypes } = state;
  const documents = createCustomDocuments({
    owners,
    onError: error => state.errors.push(error),
    note,
    store
  });
  const textStandIn = textStandIns({
    surfaces,
    store
  });
  const documentStandIn = documentStandIns({
    surfaces,
    documents,
    store
  });
  const changed = store.delegating({
    name: "editors.changed",
    implementation(
      /** @type {ChangeEmitter} */ changes,
      /** @type {import("./custom-documents.cjs").ChangeEvent} */ event
    ) {
      const change = documents.changeOf(event);
      if (change !== undefined) {
        changes.fire(change);
      }
    }
  });

  const forgetting = store.delegating({
    name: "editors.forget",
    implementation: (/** @type {string} */ viewType) => viewTypes.delete(viewType)
  });

  /**
   * @param {{ viewType: string, kind: EditorKind, options: EditorOptions }} parts
   */
  function keepViewType({ viewType, kind, options }) {
    const changes = kind === EditorKind.EDITABLE ? new vscode.EventEmitter() : undefined;
    const kept = surfaces.keep(type => {
      const standIn =
        kind === EditorKind.TEXT
          ? textStandIn(type)
          : documentStandIn({
              kept: type,
              changes
            });
      const registration = createRegistration({
        register: next => vscode.window.registerCustomEditorProvider(viewType, standIn, next),
        options
      });
      return changes === undefined ? [registration] : [registration, changes];
    });
    const entry = {
      kind,
      kept,
      changes,
      registration: /** @type {import("./webviews/registration-options.cjs").Registration} */ (kept.owned[0])
    };
    kept.onRetired = forgetting(viewType);
    viewTypes.set(viewType, entry);
    return entry;
  }

  /** @returns {unknown[]} What went wrong since the last call */
  function takeErrors() {
    const taken = state.errors;
    state.errors = [];
    return taken;
  }

  return store.escape({
    prefix: "editors",
    functions: {
      /**
       * Registers a view type with VS Code once for the loader's lifetime; each generation rebinds the provider the
       * registration forwards to. Other options register it anew once its editors are closed, as does a provider of another
       * kind, since VS Code fixes the kind at registration.
       * @param {string} viewType
       * @param {any} provider
       * @param {EditorOptions} [options]
       */
      register(/** @type {string} */ viewType, /** @type {any} */ provider, /** @type {EditorOptions} */ options) {
        const kind = kindOf(provider);
        let entry = viewTypes.get(viewType);
        if (entry !== undefined && entry.kind !== kind) {
          state.errors.push(...surfaces.retire(entry.kept));
          entry = undefined;
        }

        entry ??= keepViewType({
          viewType,
          kind,
          options
        });
        registrations.want({
          viewType,
          kept: entry.kept,
          registration: entry.registration,
          options
        });
        const binding = surfaces.bind({
          kept: entry.kept,
          provider
        });
        const { changes } = entry;
        if (changes !== undefined) {
          generation.track(provider.onDidChangeCustomDocument(changed(changes)));
        }

        return binding;
      },
      takeErrors
    }
  });
}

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
   * Runs `call` with the running provider and its document for `handle`.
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
      throw new Error(`The extension's new version has no editor for ${handle.uri} yet`);
    }

    const record = documents.recordOf(handle);
    const document = await documents.documentFor({
      record,
      provider,
      token
    });
    return documents.within({
      record,
      task: () =>
        call({
          provider,
          document
        })
    });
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
        request: documents.recordOf(handle),
        token
      })
  });
  const save = store.delegating({
    name: "editors.document.save",
    implementation: (
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {Token} */ token
    ) =>
      onDocument({
        kept,
        handle,
        token,
        call: ({ provider, document }) => provider.saveCustomDocument(document, token)
      })
  });
  const saveAs = store.delegating({
    name: "editors.document.saveAs",
    implementation: (
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {import("vscode").Uri} */ destination,
      /** @type {Token} */ token
    ) =>
      onDocument({
        kept,
        handle,
        token,
        call: ({ provider, document }) => provider.saveCustomDocumentAs(document, destination, token)
      })
  });
  const revert = store.delegating({
    name: "editors.document.revert",
    implementation: (
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {Token} */ token
    ) =>
      onDocument({
        kept,
        handle,
        token,
        call: ({ provider, document }) => provider.revertCustomDocument(document, token)
      })
  });
  const backup = store.delegating({
    name: "editors.document.backup",
    implementation: (
      /** @type {KeptType<any>} */ kept,
      /** @type {CustomDocument} */ handle,
      /** @type {import("vscode").CustomDocumentBackupContext} */ context,
      /** @type {Token} */ token
    ) =>
      onDocument({
        kept,
        handle,
        token,
        call: ({ provider, document }) => provider.backupCustomDocument(document, context, token)
      })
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

module.exports = { createCustomEditorRegistrar };
