// After a swap, what was built from the previous `exports` is built anew

import { describeError } from "#runtime/host/log.ts";
import type { Log } from "#runtime/host/log.ts";
import { refreshMarkdown } from "#runtime/swap/public-api.ts";
import type { ApiSlot, CommandRunner } from "#runtime/swap/public-api.ts";
import { isTypedAs } from "#runtime/swap/stand-in-type.ts";

import type { ExtensionContext, LiveGenerations } from "./types.ts";

/** The live `vscode`, as what runs its commands. */
function commandRunnerOf(api: unknown) {
  if (!isTypedAs<CommandRunner>(api)) {
    throw new TypeError("There is no live API");
  }

  return api;
}

/**
 * Makes what moves the open views to the new generation.
 * @returns Rebuilds the markdown and the open views and editors from the new `exports`
 */
export function createViewAdopter({
  slot,
  context,
  live,
  log
}: {
  slot: ApiSlot;
  context: ExtensionContext;
  live: LiveGenerations;
  log: Log;
}) {
  return async function adoptViews() {
    refreshMarkdown({
      slot,
      context,
      vscode: commandRunnerOf(live.api),
      extensions: live.extensions,
      log
    });
    const errors = await live.adoptViews();
    for (const error of errors) {
      log(`An open view or editor failed to move to the new version\n${describeError(error)}`);
    }
  };
}
