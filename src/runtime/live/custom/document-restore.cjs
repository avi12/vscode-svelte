// @ts-check
// How an edited custom document moves to new code: by the handoff both providers agree on, or else through the backup
// VS Code's own hot exit takes of it, which the new provider opens. The replaced documents that made edits stay open behind it, as the undo
// history VS Code holds runs their code; an undo of such an edit changes that document, and the shown one is opened
// again from its backup
"use strict";
const { NEVER_CANCELLED } = require("../surfaces.cjs");

/** @typedef {import("vscode").CustomDocument} CustomDocument */
/** @typedef {import("./custom-documents.cjs").DocumentRecord} DocumentRecord */
/** @typedef {() => import("vscode").Uri | undefined} Destination */

/** @typedef {import("vscode").CustomReadonlyEditorProvider} Provider */
/** @typedef {import("#entrypoint/define.ts").HandoffCustomEditorProvider} HandoffProvider */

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

/**
 * Whether the new provider can open what the old one backs up. Differing handoff versions say it cannot.
 * @param {{ previous: any, next: any, destination: Destination }} parts
 */
function canRestore({ previous, next, destination }) {
  const versions = [previous.handoffVersion, next.handoffVersion];
  const isRefused = versions.every(version => typeof version === "number") && versions[0] !== versions[1];
  return !isRefused && typeof previous.backupCustomDocument === "function" && destination() !== undefined;
}

/**
 * `source` as `provider` opens it from its backup.
 * @param {object} parts
 * @param {DocumentRecord} parts.record
 * @param {CustomDocument} parts.source
 * @param {any} parts.provider
 * @param {Destination} parts.destination
 * @param {import("vscode").CancellationToken} parts.token
 * @returns {Promise<CustomDocument>}
 */
async function openFromBackup({ record, source, provider, destination, token }) {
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

/**
 * Keeps `replaced` for the history, or disposes it when it made no edit.
 * @param {{ record: DocumentRecord, replaced: CustomDocument }} parts
 */
function shelve({ record, replaced }) {
  if (record.authored.has(replaced)) {
    record.shadows.add(replaced);
    return;
  }

  replaced.dispose();
}

/**
 * @param {object} parts  What the documents' own module lends
 * @param {WeakMap<CustomDocument, DocumentRecord>} parts.byReal
 * @param {Destination} parts.destination
 * @param {(error: unknown) => void} parts.onError
 * @param {(record: DocumentRecord) => unknown} parts.onReplaced
 * @param {<T>(parts: { record: DocumentRecord, task: () => T }) => T} parts.within
 * @param {() => import("../handles/registry.cjs").OwningModule} parts.newOwner
 * @param {(ended: import("../handles/registry.cjs").OwningModule[]) => void} parts.end
 * @param {(parts: { record: DocumentRecord, provider: any }) => void} parts.keepFrom
 * @param {(parts: any) => Promise<void>} parts.disposeReplaced
 */
function createRestorer(parts) {
  const { byReal, destination, onError, onReplaced, within, newOwner, end, keepFrom, disposeReplaced } = parts;
  /**
   * Runs an edit's own code on the document that made it, then shows that document's state.
   * @param {{ record: DocumentRecord, source: CustomDocument, own: () => void | Thenable<void> }} parts
   */
  async function replayRestored({ record, source, own }) {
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

  /**
   * Puts what `make` answers in place of the record's document; on a failure that one stays, on its own code.
   * @param {object} parts
   * @param {DocumentRecord} parts.record
   * @param {any} parts.provider  Whose document `make` answers
   * @param {(previous: CustomDocument) => Promise<CustomDocument>} parts.make
   * @param {(parts: { document: CustomDocument, previous: CustomDocument }) => unknown} parts.settle
   */
  function replaceDocument({ record, provider, make, settle }) {
    const current = /** @type {Promise<CustomDocument>} */ (record.real);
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

  /**
   * Replaces the record's document with `source`, or itself, as `provider` opens it from its backup.
   * @param {{ record: DocumentRecord, source: CustomDocument | undefined, provider: any, token: any }} parts
   */
  function restore({ record, source, provider, token }) {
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

  /**
   * Moves an edited document by the providers' handoff.
   * @param {object} parts
   * @param {DocumentRecord} parts.record
   * @param {{ from: HandoffProvider, to: HandoffProvider }} parts.handoff
   * @param {import("vscode").CancellationToken} parts.token
   */
  function moveDocument({ record, handoff: { from, to }, token }) {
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

module.exports = {
  canRestore,
  createRestorer,
  handoffBetween
};
