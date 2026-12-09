// Custom editors, kept like views: VS Code holds one stand-in provider per view type, which forwards to the running
// generation's provider.

import type {
  CustomTextEditorProvider,
  CustomReadonlyEditorProvider,
  CustomEditorProvider,
  window,
  EventEmitter
} from "vscode";

import type { Disposable } from "#runtime/live/disposables.ts";
import { documentStandIns, textStandIns } from "#runtime/live/editors/stand-ins.ts";
import type { Generation } from "#runtime/live/generation.ts";
import type { Surfaces } from "#runtime/live/surfaces.ts";
import type { KeptType as surfacesKeptType } from "#runtime/live/surfaces.ts";
import { editorOptions, wantEditor } from "#runtime/live/webviews/registration-options.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { createCustomDocuments } from "./custom-documents.ts";
import type { Owners, ChangeEvent } from "./custom-documents.ts";
import type { Destination } from "./document-restore.ts";

type TextProvider = CustomTextEditorProvider;
type ReadonlyProvider = CustomReadonlyEditorProvider;
type EditableProvider = CustomEditorProvider;
type Provider = TextProvider | ReadonlyProvider | EditableProvider;
type EditorOptions = Parameters<typeof window.registerCustomEditorProvider>[2];

/**
 *
 */
export type Register = (viewType: string, provider: any, options?: EditorOptions) => Disposable;

type ChangeEmitter = EventEmitter<any>;

type KeptType<P> = surfacesKeptType<P>;
/** A view type as it is registered. */
interface EditorType {
  /** The provider's shape */
  kind: EditorKind;
  /** Its webviews and bound provider */
  kept: KeptType<any>;
  /** What an editable one reports edits on */
  changes: ChangeEmitter | undefined;
}

/** The provider shapes, which VS Code tells apart at registration and treats differently from then on. */
const EditorKind = Object.freeze({
  TEXT: "text",
  READONLY: "readonly",
  EDITABLE: "editable"
} as const);
type EditorKind = (typeof EditorKind)[keyof typeof EditorKind];

function kindOf(provider: Provider) {
  if ("resolveCustomTextEditor" in provider) {
    return EditorKind.TEXT;
  }

  return "onDidChangeCustomDocument" in provider ? EditorKind.EDITABLE : EditorKind.READONLY;
}

/** The live `window.registerCustomEditorProvider`. */
export function createCustomEditorRegistrar(parts: {
  /** The real module's parts this uses */
  vscode: {
    window: {
      registerCustomEditorProvider: Register;
    };
    EventEmitter: new () => ChangeEmitter;
  };
  generation: Generation;
  surfaces: Surfaces;
  /** Keeps what a custom document starts */
  owners: Owners;
  /** Says what a swap left pending */
  note?: ((line: string) => void) | undefined;
  store?: Store;
  /** Where a document's backup may be written */
  destination?: Destination;
}) {
  const { vscode, generation, surfaces, owners, note, store = createStore() } = parts;
  const state = store.state({
    name: "editors",
    create: () => ({
      errors: [] as unknown[],
      viewTypes: new Map() as Map<string, EditorType>
    })
  });
  const { viewTypes } = state;
  const documents = createCustomDocuments({
    owners,
    onError: error => state.errors.push(error),
    note,
    store,
    ...(parts.destination && {
      destination: parts.destination
    }),
    onReplaced: record => surfaces.refresh(record)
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
    implementation(changes: ChangeEmitter, event: ChangeEvent) {
      const change = documents.changeOf(event);
      if (change !== undefined) {
        changes.fire(change);
      }
    }
  });

  const forgetting = store.delegating({
    name: "editors.forget",
    implementation: (viewType: string) => viewTypes.delete(viewType)
  });

  function keepViewType({ viewType, kind }: { viewType: string; kind: EditorKind }) {
    const changes = kind === EditorKind.EDITABLE ? new vscode.EventEmitter() : undefined;
    const kept = surfaces.keep<any>(type => {
      const standIn =
        kind === EditorKind.TEXT
          ? textStandIn(type)
          : documentStandIn({
              kept: type,
              changes
            });
      const registration = vscode.window.registerCustomEditorProvider(viewType, standIn, editorOptions());
      return changes === undefined ? [registration] : [registration, changes];
    });
    const entry = {
      kind,
      kept,
      changes
    };
    kept.onRetired = forgetting(viewType);
    viewTypes.set(viewType, entry);
    return entry;
  }

  /** @returns What went wrong since the last call */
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
       * registration forwards to. A provider of another kind registers it anew, since VS Code fixes the kind at
       * registration.
       */
      register(viewType: string, provider: any, options?: EditorOptions) {
        const kind = kindOf(provider);
        let entry = viewTypes.get(viewType);
        if (entry !== undefined && entry.kind !== kind) {
          state.errors.push(...surfaces.retire(entry.kept));
          entry = undefined;
        }

        entry ??= keepViewType({
          viewType,
          kind
        });
        wantEditor({
          kept: entry.kept,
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
