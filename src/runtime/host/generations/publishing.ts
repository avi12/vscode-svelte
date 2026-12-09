// What the running generations say to the outside: the `exports` they make together, and what the manifest lacks

import { reportProblems } from "#runtime/host/state/generation/teardown.ts";
import { isObject } from "#runtime/shared/zod/shapes.ts";

import { lifecycle } from "./scope.ts";
import type { GenerationsScope } from "./scope.ts";

/** Publishes what runs now. */
export function createPublishing({ context, slot, running, reported, log }: GenerationsScope) {
  /** Says what the running entrypoints need that the installed manifest does not hold. */
  function reportManifest() {
    const extension = "extension" in context ? context.extension : undefined;
    reportProblems({
      manifest: isObject(extension) ? extension["packageJSON"] : undefined,
      definitions: [...running.values()].flatMap(({ definition }) => (definition === undefined ? [] : [definition])),
      reported,
      log
    });
  }

  /** Publishes the `exports` of what runs now; throws when they do not fit together. */
  function publish() {
    const api = lifecycle().publicApiOf(
      [...running].map(([name, { returned }]) => ({
        name,
        value: returned
      }))
    );
    slot.current = api;
    slot.isStale = true;
  }

  return {
    publish,
    reportManifest
  };
}
