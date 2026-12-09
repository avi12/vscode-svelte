// Activating a generation of an entrypoint

import type * as vscodeTypes from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";
import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";
import { describeError } from "#runtime/host/log.ts";
import { runEffects } from "#runtime/host/state/effects.ts";
import { GenerationEvent } from "#runtime/host/state/generation/names.ts";
import type { GenerationEventData } from "#runtime/host/state/generation/names.ts";
import { advance } from "#runtime/host/state/generation/shell.ts";
import type { Handlers } from "#runtime/host/state/generation/shell.ts";
import type { Running } from "#runtime/host/state/generation/types.ts";
import { fail, ok, Reason } from "#runtime/host/state/result.ts";
import { invoke } from "#runtime/live/operations/invocations.ts";
import { isTypedAs } from "#runtime/swap/stand-in-type.ts";

import { lifecycle } from "./scope.ts";
import type { GenerationsScope } from "./scope.ts";

/** Activates generations. */
export function createActivation({
  scope: { context, live, log, clock, fetchAs, running },
  handlersOf,
  teardown
}: {
  scope: GenerationsScope;
  handlersOf: (parts: { entry: Running; name: string }) => Handlers;
  teardown: (parts: { entry: Running; name: string; event: GenerationEventData }) => Promise<unknown>;
}) {
  /** Runs the definition's `activate` against the live API, with subscriptions of its own. */
  function register({
    definition,
    subscriptions
  }: {
    definition: Entrypoint;
    subscriptions: Running["subscriptions"];
  }) {
    const vscode = live.api;
    const wrapped = live.wrapContext({
      context,
      subscriptions
    });
    const isLive = isTypedAs<typeof vscodeTypes>(vscode) && isTypedAs<vscodeTypes.ExtensionContext>(wrapped);
    if (!isLive) {
      throw new TypeError("There is no live API");
    }

    return lifecycle().activateEntrypoint({
      vscode,
      definition,
      ...(fetchAs && {
        fetchAs
      }),
      context: wrapped
    });
  }

  /**
   * Activates one generation; a partial activation is cleaned up.
   * @returns Whether it activated; a partial activation is cleaned up
   */
  return async function activate({
    entrypoint: { name, file },
    exported,
    failure,
    generation
  }: {
    entrypoint: HostEntrypoint;
    exported: unknown;
    /** What to log if it throws. */
    failure: string;
    /** Tags what its code asks of the web. */
    generation: number;
  }) {
    const next: Running = {
      file,
      generation,
      exported,
      definition: undefined,
      subscriptions: [],
      returned: undefined,
      phase: undefined
    };
    advance({
      entry: next,
      name,
      event: {
        type: GenerationEvent.START
      }
    });
    running.set(name, next);
    try {
      const definition = lifecycle().definitionOf({
        name,
        exported
      });
      next.definition = definition;
      next.returned = await live.runInScope({
        scope: name,
        task: () =>
          clock.run({
            tag: {
              scope: name,
              generation
            },
            // The activation is an invocation, so what it starts while pending is tied to it
            task: () =>
              invoke({
                label: `activate ${name}`,
                scope: name,
                isActivation: true,
                task: () =>
                  register({
                    definition,
                    subscriptions: next.subscriptions
                  })
              })
          })
      });
      const effects = advance({
        entry: next,
        name,
        event: {
          type: GenerationEvent.ACTIVATED
        }
      });
      const outcomes = await runEffects({
        effects,
        handlers: handlersOf({
          entry: next,
          name
        }),
        log
      });
      const broken = outcomes.find(({ result }) => !result.ok);
      if (broken && !broken.result.ok) {
        throw broken.result.error.cause;
      }

      return ok({ generation });
    } catch (error) {
      await teardown({
        entry: next,
        name,
        event: {
          type: GenerationEvent.ACTIVATE_FAILED,
          message: `${failure}\n${describeError(error)}`
        }
      });
      return fail({
        kind: Reason.ACTIVATE_FAILED,
        cause: error
      });
    }
  };
}
