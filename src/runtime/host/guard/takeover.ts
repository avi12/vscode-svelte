// What a handover of the runtime keeps in the ledger, so a failed one is rolled back and the next save retries it

import type * as vscodeTypes from "vscode";

import { isRestart, mergeRestarts, restart, restartOf, RestartReason, SWAP } from "#runtime/host/changes/plan.ts";
import type { Change } from "#runtime/host/session.ts";
import type { Session, Startup } from "#runtime/host/session.ts";
import { listenForSignals } from "#runtime/host/signal/signals.ts";

import type { Ledger } from "./ledger.ts";

/** The line that says the previous runtime is kept. */
export function keptLine(reason: string) {
  return `Kept the previous runtime: ${reason}; the next save retries`;
}

/**
 * What the ledger holds of a restart, whichever version of the runtime wrote it: the enum, or the boolean before it.
 */
function pendingRestart(ledger: Ledger) {
  return ledger.restart ?? (ledger.isRestartPending ? restart(RestartReason.REQUESTED) : SWAP);
}

/**
 * The change to hand over: with it, all that changed since the last takeover that held. The change may ask for a
 * restart as the enum or as the boolean an earlier signal sends; the one handed on carries both, so a session of
 * either version reads it.
 */
export function addPending({ ledger, change }: { ledger: Ledger; change: Change }) {
  for (const name of change.modules) {
    ledger.pending.add(name);
  }
  ledger.restart = mergeRestarts({
    first: pendingRestart(ledger),
    second: restartOf(change)
  });
  ledger.isRestartPending = isRestart(ledger.restart);
  return {
    modules: [...ledger.pending],
    isRestartNeeded: ledger.isRestartPending,
    restart: ledger.restart
  };
}

/** What a signal to replace the runtime asks, with a change of the options as a restart for that reason. */
export function replacement({
  change,
  isOptionsChanged
}: {
  change:
    | {
        modules?: string[] | undefined;
        isRestartNeeded?: boolean | undefined;
      }
    | undefined;
  isOptionsChanged: boolean;
}) {
  const asked = restartOf(change);
  const isRestartForOptions = isOptionsChanged && !isRestart(asked);
  const request = isRestartForOptions ? restart(RestartReason.OPTIONS_CHANGED) : asked;
  return {
    modules: change?.modules ?? [],
    isRestartNeeded: isRestart(request),
    restart: request
  };
}

/** Forgets the changes a takeover that held has applied. */
export function settlePending(ledger: Ledger) {
  ledger.pending.clear();
  ledger.isRestartPending = false;
  ledger.restart = SWAP;
}

/** What the loader says of a runtime it could not load, as one line. */
export function loaderLine(message: string) {
  const [head = "", reason] = message.split("\n");
  const isLoadFailure = head.startsWith("Could not apply the changed loader") && reason !== undefined;
  return isLoadFailure ? keptLine(reason) : message;
}

/**
 * A session that runs nothing and only waits for the next change of the runtime, for one that could not start at all.
 */
export function createDormant({
  startup: { options, replace },
  ledger,
  vscode,
  outputName,
  reason
}: {
  startup: Startup;
  ledger: Ledger;
  vscode: typeof vscodeTypes;
  outputName: string;
  reason: string;
}) {
  const output = vscode.window.createOutputChannel(outputName);

  function log(message: string) {
    output.appendLine(loaderLine(message));
  }

  if (ledger.notice) {
    log(ledger.notice);
    ledger.notice = undefined;
  }

  log(`Waiting for the next save, as the extension could not start\n${reason}`);
  const stopListening = listenForSignals({
    seen: ledger.seenSignal,
    onReconfigure(next) {
      Object.assign(options, next);
      replace(
        addPending({
          ledger,
          change: {
            modules: [],
            isRestartNeeded: true,
            restart: restart(RestartReason.OPTIONS_CHANGED)
          }
        })
      );
    },
    onReplace(next, change) {
      Object.assign(options, next);
      replace(
        addPending({
          ledger,
          change: {
            modules: change?.modules ?? [],
            isRestartNeeded: true,
            restart: restart(RestartReason.REQUESTED)
          }
        })
      );
    },
    log
  });
  async function stop() {
    ledger.seenSignal = stopListening();
    output.dispose();
  }
  const session: Session = {
    log,
    stop,
    async release() {
      await stop();
      return undefined;
    }
  };
  return session;
}
