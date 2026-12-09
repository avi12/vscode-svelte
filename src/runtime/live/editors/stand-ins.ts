// The providers VS Code holds for custom editors, which forward to the running generation's.

import type {
  CancellationToken,
  CustomDocument,
  CustomDocumentBackupContext,
  CustomDocumentOpenContext,
  CustomEditorProvider,
  CustomReadonlyEditorProvider,
  CustomTextEditorProvider,
  EventEmitter,
  TextDocument,
  Uri,
  WebviewPanel
} from "vscode";

import type { createCustomDocuments } from "#runtime/live/custom/custom-documents.ts";
import { found, Missing, missing, orThrow } from "#runtime/live/custom/outcome.ts";
import type { Surfaces } from "#runtime/live/surfaces/surfaces.ts";
import type { KeptType, ResolveParts } from "#runtime/live/surfaces/surfaces.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import type { Store } from "#runtime/swap/kernel.ts";
import { isTypedAs } from "#runtime/swap/stand-in-type.ts";

type TextProvider = CustomTextEditorProvider;
type ReadonlyProvider = CustomReadonlyEditorProvider;
type EditableProvider = CustomEditorProvider;

type Token = CancellationToken;

type Documents = ReturnType<typeof createCustomDocuments>;
type ChangeEmitter = EventEmitter<unknown>;

const isDocumentProvider = lazyGuard(z =>
  z.custom<EditableProvider>(value => typeof value === "object" && value !== null)
);

/** Names how each stand-in's webview is resolved. */
const Resolver = Object.freeze({
  TEXT: "textEditor",
  DOCUMENT: "documentEditor"
} as const);

/** The provider VS Code holds for a text editor: VS Code owns the document, so only the webview moves. */
export function textStandIns({ surfaces, store }: { surfaces: Surfaces; store: Store }) {
  surfaces.resolving({
    resolver: Resolver.TEXT,
    resolve: ({ provider, wrapped, request, token }: ResolveParts<TextProvider, WebviewPanel, TextDocument>) =>
      provider.resolveCustomTextEditor(request, wrapped, token)
  });
  const resolve = store.delegating({
    name: "editors.text.resolve",
    implementation: (kept: KeptType<unknown>, document: TextDocument, panel: WebviewPanel, token: Token) =>
      surfaces.open({
        kept,
        real: panel,
        resolver: Resolver.TEXT,
        request: document,
        token
      })
  });

  return (kept: KeptType<unknown>) => {
    const standIn: TextProvider = { resolveCustomTextEditor: resolve(kept) };
    return standIn;
  };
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
  async function onDocument<Result>({
    kept,
    handle,
    token,
    call
  }: {
    kept: KeptType<unknown>;
    handle: CustomDocument;
    token: Token;
    call: (parts: { provider: EditableProvider; document: CustomDocument }) => Result | PromiseLike<Result>;
  }) {
    const { provider } = kept;
    if (!isDocumentProvider(provider)) {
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
    async resolve({
      provider,
      wrapped,
      request,
      token
    }: ResolveParts<EditableProvider, WebviewPanel, Parameters<Documents["documentFor"]>[0]["record"]>) {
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
    async implementation(kept: KeptType<unknown>, uri: Uri, openContext: CustomDocumentOpenContext, token: Token) {
      const record = documents.add({
        uri,
        openContext
      });
      // With no provider (between generations) the next one opens it
      if (isDocumentProvider(kept.provider)) {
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
    implementation: (kept: KeptType<unknown>, handle: CustomDocument, panel: WebviewPanel, token: Token) =>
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
    async implementation(kept: KeptType<unknown>, handle: CustomDocument, token: Token) {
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
    async implementation(kept: KeptType<unknown>, handle: CustomDocument, destination: Uri, token: Token) {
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
    async implementation(kept: KeptType<unknown>, handle: CustomDocument, token: Token) {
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
      kept: KeptType<unknown>,
      handle: CustomDocument,
      context: CustomDocumentBackupContext,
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

  return ({ kept, changes }: { kept: KeptType<unknown>; changes: ChangeEmitter | undefined }) => {
    const readonly: ReadonlyProvider = {
      openCustomDocument: openDocument(kept),
      resolveCustomEditor: resolveEditor(kept)
    };
    if (changes === undefined) {
      return readonly;
    }

    const { event } = changes;
    // What the emitter fires is what VS Code's event takes, as `changeOf` makes it
    if (!isTypedAs<EditableProvider["onDidChangeCustomDocument"]>(event)) {
      throw new TypeError("No change event");
    }

    const editable: EditableProvider = {
      ...readonly,
      onDidChangeCustomDocument: event,
      saveCustomDocument: save(kept),
      saveCustomDocumentAs: saveAs(kept),
      revertCustomDocument: revert(kept),
      backupCustomDocument: backup(kept)
    };
    return editable;
  };
}
