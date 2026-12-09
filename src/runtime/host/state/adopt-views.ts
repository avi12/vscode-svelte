// After a swap, what was built from the previous `exports` is built anew

import { refreshMarkdown } from "../../swap/public-api.ts";
import { describeError } from "../log.ts";

/** @returns Rebuilds the markdown and the open views and editors from the new `exports` */
export function createViewAdopter({
  slot,
  context,
  live,
  log
}: {
  slot: import("../../swap/public-api.ts").ApiSlot;
  context: import("./generation-types.ts").ExtensionContext;
  live: import("./generation-types.ts").LiveGenerations;
  log: import("../log.ts").Log;
}): () => Promise<void> {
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
