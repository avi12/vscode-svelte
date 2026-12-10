// A session's start, made safe: it runs its own modules, and what fails is cleaned up, then rolled back or waited out

import { OUTPUT_CHANNEL_NAME } from "#runtime/host/core.ts";
import { describeError } from "#runtime/host/log.ts";
import type { Startup } from "#runtime/host/session.ts";
import type { Session } from "#runtime/host/session.ts";
import { messageOf } from "#runtime/host/state/result.ts";
import { loadZod } from "#runtime/shared/zod/load.ts";

import { ledgerOf } from "./ledger.ts";
import type { Ledger } from "./ledger.ts";
import { createDormant, keptLine } from "./takeover.ts";
import { vscodeModule } from "./vscode-module.ts";

/** What the guard gives a start besides the loader's own */
export interface Guarded {
  /** Whether it takes over from a running session */
  isTakeover: boolean;
  /** What outlives every version of the runtime */
  ledger: Ledger;
  /** What failed last, for the one line a takeover says */
  failure: { last: string | undefined };
}

/**
 * Starts the entrypoints, or takes over those the previous session left running. A takeover that fails throws, so the
 * loader starts the previous version again; a start with nothing to fall back to answers a session that waits for the
 * next change.
 */
export function guardStart({
  graph,
  startSession
}: {
  /** The modules of the session */
  graph: { adopt(): void };
  startSession: (startup: Startup & Guarded) => Promise<Session>;
}) {
  return async function start(startup: Startup) {
    // Whatever loaded since, this session runs its own modules
    graph.adopt();
    loadZod(startup.options.packageFolder);
    const isTakeover = "handed" in startup;
    const { handed } = startup;
    const discard = handed?.discard;
    const ledger = ledgerOf(startup.options.root);

    const failure: Guarded["failure"] = { last: undefined };
    try {
      return await startSession({
        ...startup,
        isTakeover,
        ledger,
        failure
      });
    } catch (error) {
      // What was handed over still holds its commands and views, which what starts next registers again
      try {
        await discard?.();
      } catch (discardError) {
        handed?.output.appendLine(describeError(discardError));
      }

      const [reason = ""] = String(messageOf(error) ?? error).split("\n");
      if (isTakeover) {
        const detail = failure.last ? ` (${failure.last})` : "";
        ledger.notice = keptLine(reason + detail);
        throw error;
      }

      return createDormant({
        startup,
        ledger,
        vscode: vscodeModule(),
        outputName: OUTPUT_CHANNEL_NAME,
        reason: describeError(error)
      });
    }
  };
}
