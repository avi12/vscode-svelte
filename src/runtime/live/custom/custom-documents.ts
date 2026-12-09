// The custom documents VS Code holds. VS Code keeps one document object per open file for as long as it is open, so
// it gets a stable handle, and the handle stands for the document of whichever generation opened it last. A document
// that was never edited is opened again by the new code. An edited one moves by the handoff both providers agree on,
// when every edit is data the new code can undo, or else through its backup (`document-restore.cjs`); it is kept as it
// is only when neither can carry its unsaved changes.

import type { CustomDocument } from "vscode";
import type {
  CustomDocumentOpenContext,
  CustomReadonlyEditorProvider,
  CustomDocumentEditEvent,
  CustomDocumentContentChangeEvent,
  Uri,
  CancellationToken
} from "vscode";

import type { HandoffCustomEditorProvider } from "#entrypoint/define.ts";
import type { OwningModule, Handles } from "#runtime/live/handles/registry.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { canRestore, createRestorer, handoffBetween } from "./document-restore.ts";
import type { Destination } from "./document-restore.ts";
import { found, Missing, missing } from "./outcome.ts";
import type { Outcome } from "./outcome.ts";

type Owner = OwningModule;
/**
 *
 */
export type Owners = Pick<Handles, "keep" | "endOwner">;
type OpenContext = CustomDocumentOpenContext;
type Provider = CustomReadonlyEditorProvider;
/**
 *
 */
export type ChangeEvent = CustomDocumentEditEvent | CustomDocumentContentChangeEvent;
type EditEvent = CustomDocumentEditEvent & { edit?: unknown };
type HandoffProvider = HandoffCustomEditorProvider;
/**
 *
 */
export interface DocumentRecord {
  /** What VS Code holds */
  handle: CustomDocument;
  /** How VS Code asked to open it */
  openContext: OpenContext;
  /** The provider that opened `real` */
  openedBy: Provider | undefined;
  /** The extension's own document */
  real: Promise<CustomDocument> | undefined;
  /** Whether it holds changes no new generation can read back from the file */
  isEdited: boolean;
  /** Whether every edit VS Code can undo is data another provider can apply */
  isPortable: boolean;
  /** Whether a handoff is under way */
  isAdopting: boolean;
  /** Whether `real` was made from another document's handoff */
  isAdopted: boolean;
  /** The provider the document was already found not to move to */
  refusedBy: Provider | undefined;
  /** Own what the document's code starts; the last one is the newest code's */
  owners: Owner[];
  /** The provider of each document opened */
  openers: Map<CustomDocument, any>;
  /** The documents the undo history runs */
  authored: Set<CustomDocument>;
  /** Replaced documents kept open for the history */
  shadows: Set<CustomDocument>;
}

/** A document opened again reads the file: it has no backup and no untitled content. */
const FROM_FILE: OpenContext = Object.freeze({
  backupId: undefined,
  untitledDocumentData: undefined
});

function newOwner() {
  return {
    key: "document",
    file: "document"
  };
}

/**
 *
 */
export function createCustomDocuments(parts: {
  /** Keeps what a document starts for as long as it is held */
  owners: Owners;
  /** Told when a handoff or disposing a replaced document throws */
  onError: (error: unknown) => void;
  /** Says what a swap left pending */
  note?: ((line: string) => void) | undefined;
  store?: Store;
  /** Where a backup may be written */
  destination?: Destination;
  /** The shown document was opened again */
  onReplaced?: (record: DocumentRecord) => unknown;
}) {
  const { owners, onError, note = () => {}, store = createStore() } = parts;
  const { destination = () => undefined, onReplaced = () => {} } = parts;
  const { byHandle, byReal } = store.state({
    name: "documents",
    create: () => ({
      byHandle: new WeakMap() as WeakMap<CustomDocument, DocumentRecord>,
      byReal: new WeakMap() as WeakMap<CustomDocument, DocumentRecord>
    })
  });
  const disposeReal = store.delegating({
    name: "documents.dispose",
    async implementation(record: DocumentRecord) {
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
    implementation: (event: EditEvent) =>
      replay({
        event,
        own: () => event.undo(),
        handedOff: ({ provider, document }) => provider.undoEdit(document, event.edit)
      })
  });
  const redo = store.delegating({
    name: "documents.redo",
    implementation: (event: EditEvent) =>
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

  function end(ended: Owner[]) {
    for (const owner of ended) {
      owners.endOwner(owner);
    }
  }

  /** Runs `task`, a call into the document's code, so that what it starts lasts as long as the document. */
  function within<T>({ record, task }: { record: DocumentRecord; task: () => T }) {
    const owner = record.owners.at(-1);
    return owner
      ? (owners.keep({
          owner,
          task
        }) as T)
      : task();
  }

  /**
   * Undoes or redoes an edit: with the code that made it, unless its document has since been handed off, which leaves
   * that code's closures on a disposed document.
   */
  function replay({
    event,
    own,
    handedOff
  }: {
    event: EditEvent;
    own: () => void | Thenable<void>;
    handedOff: (parts: { provider: HandoffProvider; document: CustomDocument }) => void | Thenable<void>;
  }) {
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
                provider: record.openedBy as HandoffProvider,
                document
              })
            : own()
      })
    );
  }

  function add({ uri, openContext }: { uri: Uri; openContext: OpenContext }) {
    const record: DocumentRecord = {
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

  function recordOf(handle: CustomDocument): Outcome<DocumentRecord> {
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
  function keepFrom({ record, provider }: { record: DocumentRecord; provider: Provider }) {
    record.refusedBy = provider;
    note(`Pending: ${record.handle.uri} has edits, so its document keeps the old code until you close it`);
  }

  /** The document `provider` works on: one it opened or adopted, unless the record's is edited and cannot move. */
  function documentFor({
    record,
    provider,
    token
  }: {
    record: DocumentRecord;
    provider: Provider;
    token: CancellationToken;
  }) {
    const { real: current, openedBy } = record;
    if (current !== undefined) {
      const isSettled = openedBy === provider || (record.isEdited && record.refusedBy === provider);
      if (isSettled) {
        return current;
      }

      if (record.isEdited) {
        const handoff = handoffBetween({
          record,
          previous: openedBy as Provider,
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
      let document: CustomDocument;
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

  /** Disposes the document `next` took the place of, and ends what only that one had started. */
  async function disposeReplaced({
    record,
    previous,
    next,
    stale
  }: {
    record: DocumentRecord;
    previous: Promise<CustomDocument> | undefined;
    next: CustomDocument;
    stale: Owner[];
  }) {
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
   */
  function changeOf(event: ChangeEvent) {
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
