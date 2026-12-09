// What a generation's life leaves to say or to undo: the manifest problems of what runs, and the subscriptions of what stops

import type { Entrypoint } from "#entrypoint/define.ts";
import type * as contributionsTypes from "#runtime/entrypoints/contributions.ts";
import { logDisposeErrors } from "#runtime/host/log.ts";
import type { Log } from "#runtime/host/log.ts";

/** Required at each use, so what runs after a signal is the version on disk. */
function contributionsModule() {
  const found: typeof contributionsTypes = require("#runtime/entrypoints/contributions.ts");
  return found;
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
  definitions: Entrypoint[];
  /** What was said already, so an unchanged problem is said once. */
  reported: Set<string>;
  log: Log;
}) {
  if (manifest === undefined) {
    return;
  }

  const { checkContributions } = contributionsModule();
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
export function disposeSubscriptions({ subscriptions, log }: { subscriptions: { dispose(): unknown }[]; log: Log }) {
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
