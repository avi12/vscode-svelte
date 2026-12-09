// How an edited custom document moves to new code: by the handoff both providers agree on, or else through the backup
// VS Code's own hot exit takes of it, which the new provider opens. The replaced documents that made edits stay open behind it, as the undo
// history VS Code holds runs their code; an undo of such an edit changes that document, and the shown one is opened
// again from its backup

import type { CustomDocument } from "vscode";

import { NEVER_CANCELLED } from "../surfaces.ts";
import type { DocumentRecord } from "./custom-documents.ts";

/**
 *
 */
export type Destination = () => import("vscode").Uri | undefined;

type Provider = import("vscode").CustomReadonlyEditorProvider;
type HandoffProvider = import("#entrypoint/define.ts").HandoffCustomEditorProvider;

function canHandOff(provider: Provider): provider is HandoffProvider {
  const { handoffVersion, handoff, adopt, undoEdit, redoEdit } = provider as Partial<HandoffProvider>;
  const hasVersion = typeof handoffVersion === "number";
  return hasVersion && [handoff, adopt, undoEdit, redoEdit].every(member => typeof member === "function");
}

/** Both providers when the record's edited document can move from one to the other. */
export function handoffBetween({
  record,
  previous,
  next
}: {
  record: DocumentRecord;
  previous: Provider;
  next: Provider;
}):
  | {
      from: HandoffProvider;
      to: HandoffProvider;
    }
  | undefined {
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

/** Whether the new provider can open what the old one backs up. Differing handoff versions say it cannot. */
export function canRestore({ previous, next, destination }: { previous: any; next: any; destination: Destination }) {
  const versions = [previous.handoffVersion, next.handoffVersion];
  const isRefused = versions.every(version => typeof version === "number") && versions[0] !== versions[1];
  return !isRefused && typeof previous.backupCustomDocument === "function" && destination() !== undefined;
}

/** `source` as `provider` opens it from its backup. */
async function openFromBackup({
  record,
  source,
  provider,
  destination,
  token
}: {
  record: DocumentRecord;
  source: CustomDocument;
  provider: any;
  destination: Destination;
  token: import("vscode").CancellationToken;
}): Promise<CustomDocument> {
  const opener = record.openers.get(source);
  const backup = await opener.backupCustomDocument(source, { destination: destination() }, token);
  try {
    return await provider.openCustomDocument(
      record.handle.uri,
      {
        backupId: backup.id,
        untitledDocumentData: undefined
      },
      token
    );
  } finally {
    await backup.delete?.();
  }
}

/** Keeps `replaced` for the history, or disposes it when it made no edit. */
function shelve({ record, replaced }: { record: DocumentRecord; replaced: CustomDocument }) {
  if (record.authored.has(replaced)) {
    record.shadows.add(replaced);
    return;
  }

  replaced.dispose();
}

/** @param parts - What the documents' own module lends */
export function createRestorer(parts: {
  byReal: WeakMap<CustomDocument, DocumentRecord>;
  destination: Destination;
  onError: (error: unknown) => void;
  onReplaced: (record: DocumentRecord) => unknown;
  within: <T>(parts: { record: DocumentRecord; task: () => T }) => T;
  newOwner: () => import("../handles/registry.ts").OwningModule;
  end: (ended: import("../handles/registry.ts").OwningModule[]) => void;
  keepFrom: (parts: { record: DocumentRecord; provider: any }) => void;
  disposeReplaced: (parts: any) => Promise<void>;
}) {
  const { byReal, destination, onError, onReplaced, within, newOwner, end, keepFrom, disposeReplaced } = parts;
  /** Runs an edit's own code on the document that made it, then shows that document's state. */
  async function replayRestored({
    record,
    source,
    own
  }: {
    record: DocumentRecord;
    source: CustomDocument;
    own: () => void | Thenable<void>;
  }) {
    const current = await record.real;
    await within({
      record,
      task: own
    });
    const isShown = current === source || !record.shadows.has(source);
    if (isShown) {
      return;
    }

    await restore({
      record,
      source,
      provider: record.openedBy,
      token: NEVER_CANCELLED
    });
    await onReplaced(record);
  }

  /** Puts what `make` answers in place of the record's document; on a failure that one stays, on its own code. */
  function replaceDocument({
    record,
    provider,
    make,
    settle
  }: {
    record: DocumentRecord;
    /** Whose document `make` answers */
    provider: any;
    make: (previous: CustomDocument) => Promise<CustomDocument>;
    settle: (parts: { document: CustomDocument; previous: CustomDocument }) => unknown;
  }) {
    const current = record.real as Promise<CustomDocument>;
    const from = record.openedBy;

    async function move() {
      const previous = await current;
      // What the old document started may be handed on, so its owners stay beside the new one
      const owner = newOwner();
      record.owners.push(owner);
      try {
        const document = await make(previous);
        byReal.set(document, record);
        record.openers.set(document, provider);
        await settle({
          document,
          previous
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
          provider
        });
        return previous;
      } finally {
        record.isAdopting = false;
      }
    }

    record.openedBy = provider;
    record.real = move();
    return record.real;
  }

  /** Replaces the record's document with `source`, or itself, as `provider` opens it from its backup. */
  function restore({
    record,
    source,
    provider,
    token
  }: {
    record: DocumentRecord;
    source: CustomDocument | undefined;
    provider: any;
    token: any;
  }) {
    return replaceDocument({
      record,
      provider,
      make: previous =>
        within({
          record,
          task: () =>
            openFromBackup({
              record,
              source: source ?? previous,
              provider,
              destination,
              token
            })
        }),
      settle({ previous }) {
        record.isAdopted = false;
        shelve({
          record,
          replaced: previous
        });
      }
    });
  }

  /** Moves an edited document by the providers' handoff. */
  function moveDocument({
    record,
    handoff: { from, to },
    token
  }: {
    record: DocumentRecord;
    handoff: {
      from: HandoffProvider;
      to: HandoffProvider;
    };
    token: import("vscode").CancellationToken;
  }) {
    record.isAdopting = true;
    return replaceDocument({
      record,
      provider: to,
      async make(previous) {
        const state = within({
          record,
          task: () => from.handoff(previous)
        });
        return within({
          record,
          task: () => to.adopt(record.handle.uri, state, token)
        });
      },
      async settle({ document, previous }) {
        record.isAdopted = true;
        await disposeReplaced({
          record,
          previous: Promise.resolve(previous),
          next: document,
          stale: []
        });
      }
    });
  }

  return {
    restore,
    replayRestored,
    moveDocument
  };
}
