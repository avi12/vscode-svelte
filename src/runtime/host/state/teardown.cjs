// @ts-check
// What a generation's life leaves to say or to undo: the manifest problems of what runs, and the subscriptions of what stops
"use strict";
const { logDisposeErrors } = require("../log.cjs");

/**
 * Says what the running entrypoints need that the installed manifest does not hold, once each.
 * @param {object} parts
 * @param {unknown} parts.manifest The installed `package.json`, when the extension has one.
 * @param {import("../../../entrypoint/define.ts").Entrypoint[]} parts.definitions What the running entrypoints define.
 * @param {Set<string>} parts.reported What was said already, so an unchanged problem is said once.
 * @param {import("../log.cjs").Log} parts.log
 */
function reportProblems({ manifest, definitions, reported, log }) {
  if (manifest === undefined) {
    return;
  }

  // Required at each use, so what runs after a signal is the version on disk
  const { checkContributions } = /** @type {typeof import("../../entrypoints/contributions.cjs")} */ (
    require("../../entrypoints/contributions.cjs")
  );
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

/**
 * Disposes the subscriptions newest first; one that throws does not leave the rest.
 * @param {{ subscriptions: { dispose(): unknown }[], log: import("../log.cjs").Log }} parts
 */
function disposeSubscriptions({ subscriptions, log }) {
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

module.exports = {
  reportProblems,
  disposeSubscriptions
};
