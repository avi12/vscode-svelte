// What a generation's life leaves to say or to undo: the manifest problems of what runs, and the subscriptions of what stops

import { logDisposeErrors } from "../log.ts";

function contributionsModule(): typeof import("../../entrypoints/contributions.ts") {
  return require("../../entrypoints/contributions.ts");
}

/** Says what the running entrypoints need that the installed manifest does not hold, once each. */
export function reportProblems({
  manifest,
  definitions,
  reported,
  log
}: {
  /** The installed `package.json`, when the extension has one. */
  manifest: unknown;
  /** What the running entrypoints define. */
  definitions: import("../../../entrypoint/define.ts").Entrypoint[];
  /** What was said already, so an unchanged problem is said once. */
  reported: Set<string>;
  log: import("../log.ts").Log;
}) {
  if (manifest === undefined) {
    return;
  }

  // Required at each use, so what runs after a signal is the version on disk
  const { checkContributions } = contributionsModule() as typeof import("../../entrypoints/contributions.ts");
  for (const problem of checkContributions({
    manifest,
    definitions
  })) {
    if (!reported.has(problem)) {
      reported.add(problem);
      log(`Manifest: ${problem}`);
    }
  }
}

/** Disposes the subscriptions newest first; one that throws does not leave the rest. */
export function disposeSubscriptions({
  subscriptions,
  log
}: {
  subscriptions: { dispose(): unknown }[];
  log: import("../log.ts").Log;
}) {
  for (const subscription of subscriptions.splice(0).reverse()) {
    try {
      subscription.dispose();
    } catch (error) {
      logDisposeErrors({
        errors: [error],
        log
      });
    }
  }
}
