// Ending a session, and judging a takeover: both answer with a result, and leave throwing to the guard that tells the loader

import { describeError } from "#runtime/host/log.ts";
import { fail, ok, Reason } from "#runtime/host/state/result.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

/** A step that answered that it failed, rather than throwing. */
const isFailure = lazyGuard(z => z.object({ ok: z.literal(false) }));

/**
 * Runs the steps of ending one after the other; one that throws or answers a failure does not leave the rest running.
 * @returns A failure when a step failed, after all ran
 */
export async function runSteps({ steps, log }: { steps: (() => unknown)[]; log: (message: string) => void }) {
  let failures = 0;
  for (const step of steps) {
    try {
      const ended = await step();
      failures += isFailure(ended) ? 1 : 0;
    } catch (error) {
      failures += 1;
      log(describeError(error));
    }
  }

  if (failures === 0) {
    return ok(undefined);
  }

  return fail({
    kind: Reason.STOP_FAILED,
    message: `${failures} step(s) of ending the session failed`
  });
}

/**
 * Whether a takeover kept everything the previous session ran.
 * @returns A failure naming what did not activate
 */
export function checkTakeover({
  discovered,
  expected,
  running
}: {
  discovered: { name: string }[];
  expected: string[];
  running: Set<string>;
}) {
  const lost = discovered.filter(({ name }) => expected.includes(name) && !running.has(name));
  if (lost.length === 0) {
    return ok(undefined);
  }

  return fail({
    kind: Reason.TAKEOVER_LOST,
    message: `${lost.map(({ name }) => name).join(", ")} did not activate`
  });
}
