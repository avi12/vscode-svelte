// After a swap, what was built from the previous `exports` is built anew

import { describeError } from "#runtime/host/log.ts";
import type { Log } from "#runtime/host/log.ts";
import { refreshMarkdown } from "#runtime/swap/public-api.ts";
import type { ApiSlot } from "#runtime/swap/public-api.ts";

import type { ExtensionContext, LiveGenerations } from "./types.ts";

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
      vscode: live.api,
      extensions: live.extensions,
      log
    });
    const errors = await live.adoptViews();
    for (const error of errors) {
      log(`An open view or editor failed to move to the new version\n${describeError(error)}`);
    }
  };
}
