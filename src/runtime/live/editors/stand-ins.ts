// The providers VS Code holds for custom editors, which forward to the running generation's.

import { found, Missing, missing, orThrow } from "../custom/outcome.ts";

type TextProvider = import("vscode").CustomTextEditorProvider;
type ReadonlyProvider = import("vscode").CustomReadonlyEditorProvider;
type EditableProvider = import("vscode").CustomEditorProvider;
import type { CustomDocument } from "vscode";

type Token = import("vscode").CancellationToken;
import type { Surfaces } from "../surfaces.ts";

type Documents = ReturnType<typeof import("../custom/custom-documents.ts").createCustomDocuments>;
type ChangeEmitter = import("vscode").EventEmitter<any>;
import type { Store } from "../../swap/kernel.ts";

type KeptType<P> = import("../surfaces.ts").KeptType<P>;

/** Names how each stand-in's webview is resolved. */
const Resolver = Object.freeze({
  TEXT: "textEditor",
  DOCUMENT: "documentEditor"
} as const);

/** The provider VS Code holds for a text editor: VS Code owns the document, so only the webview moves. */
export function textStandIns({ surfaces, store }: { surfaces: Surfaces; store: Store }) {
  surfaces.resolving({
    resolver: Resolver.TEXT,
    resolve: ({ provider, wrapped, request, token }) => provider.resolveCustomTextEditor(request, wrapped, token)
  });
  const resolve = store.delegating({
    name: "editors.text.resolve",
    implementation: (
      kept: KeptType<TextProvider>,
      document: import("vscode").TextDocument,
      panel: import("vscode").WebviewPanel,
      token: Token
    ) =>
      surfaces.open({
        kept,
        real: panel,
        resolver: Resolver.TEXT,
        request: document,
        token
      })
  });

  return (kept: KeptType<TextProvider>): TextProvider => ({ resolveCustomTextEditor: resolve(kept) });
}

/** The providers VS Code holds for editors with their own documents; with `changes` one can also save them. */
export function documentStandIns({
  surfaces,
  documents,
  store
}: {
  surfaces: Surfaces;
  documents: Documents;
  store: Store;
}) {
  /** Runs `call` with the running provider and its document for `handle`, or says why it cannot. */
  async function onDocument<T>({
    kept,
    handle,
    token,
    call
  }: {
    kept: KeptType<any>;
    handle: CustomDocument;
    token: Token;
    call: (parts: { provider: EditableProvider; document: CustomDocument }) => T | PromiseLike<T>;
  }) {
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
      kept: KeptType<any>,
      uri: import("vscode").Uri,
      openContext: import("vscode").CustomDocumentOpenContext,
      token: Token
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
    implementation: (kept: KeptType<any>, handle: CustomDocument, panel: import("vscode").WebviewPanel, token: Token) =>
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
    async implementation(kept: KeptType<any>, handle: CustomDocument, token: Token) {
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
    async implementation(kept: KeptType<any>, handle: CustomDocument, destination: import("vscode").Uri, token: Token) {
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
    async implementation(kept: KeptType<any>, handle: CustomDocument, token: Token) {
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
      kept: KeptType<any>,
      handle: CustomDocument,
      context: import("vscode").CustomDocumentBackupContext,
      token: Token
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

  return ({
    kept,
    changes
  }: {
    kept: KeptType<any>;
    changes: ChangeEmitter | undefined;
  }): ReadonlyProvider | EditableProvider => {
    const readonly: ReadonlyProvider = {
      openCustomDocument: openDocument(kept),
      resolveCustomEditor: resolveEditor(kept)
    };
    if (changes === undefined) {
      return readonly;
    }

    const editable: EditableProvider = {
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
