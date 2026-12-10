// Replacing an entrypoint's running generation with the next one

import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";
import { ClockGeneration, Effect } from "#runtime/host/state/generation/names.ts";
import { runSwitch } from "#runtime/host/state/generation/shell.ts";
import { fail, ok, Reason } from "#runtime/host/state/result.ts";

import type { createActivation } from "./activation.ts";
import { retire } from "./scope.ts";
import type { GenerationsScope } from "./scope.ts";
import type { createStopping } from "./stopping.ts";

/** Switches generations. */
export function createSwitching({
  scope: { running, live, clock, log },
  activate,
  stop,
  publish
}: {
  scope: GenerationsScope;
  activate: ReturnType<typeof createActivation>;
  stop: ReturnType<typeof createStopping>["stop"];
  publish: () => void;
}) {
  /**
   * Replaces an entrypoint's running generation; if the next one fails to activate, the previous one comes back.
   * The decisions are `stepSwitch`'s; this runs what it asks for and answers it with what happened.
   * @returns The next one running now; else why it did not, with whether the previous one runs again
   */
  return async function switchTo({
    entrypoint,
    exported,
    generation = clock.next()
  }: {
    entrypoint: HostEntrypoint;
    exported: unknown;
    generation?: number;
  }) {
    const { name } = entrypoint;
    const previous = running.get(name);
    let again = generation;
    const switched = await runSwitch({
      name,
      hasPrevious: previous !== undefined,
      log,
      handlers: {
        [Effect.BEGIN_SWAP]: () => live.beginSwap?.(),
        [Effect.RETIRE_CLOCK]({ generation: which }) {
          again = which === ClockGeneration.FRESH ? clock.next() : generation;
          retire({
            clock,
            name,
            generation: again
          });
        },
        [Effect.STOP_ENTRY]: () => stop({ name }),
        [Effect.ACTIVATE_NEXT]: () =>
          activate({
            entrypoint,
            exported,
            generation,
            failure: `activate() of ${name} threw; keeping the previous version`
          }),
        [Effect.ACTIVATE_PREVIOUS]: () =>
          activate({
            generation: again,
            entrypoint: {
              name,
              file: previous?.file ?? entrypoint.file
            },
            exported: previous?.exported,
            failure: `The previous version of ${name} threw while activating again`
          }),
        [Effect.PUBLISH]: () => publish()
      }
    });
    if (!switched.ok) {
      return switched;
    }

    const { isActivated, isRestored, failure } = switched.value;
    if (isActivated) {
      return ok({ generation });
    }

    return fail({
      kind: Reason.ACTIVATE_FAILED,
      cause: failure?.cause,
      ...(failure?.message === undefined ? {} : { message: failure.message }),
      isRestored: isRestored ?? false
    });
  };
}
