// @ts-check
// After a swap, what was built from the previous `exports` is built anew
"use strict";
const { refreshMarkdown } = require("../../swap/public-api.cjs");
const { describeError } = require("../log.cjs");

/**
 * @param {object} parts
 * @param {import("../../swap/public-api.cjs").ApiSlot} parts.slot
 * @param {import("./generation-types.cjs").ExtensionContext} parts.context
 * @param {import("./generation-types.cjs").LiveGenerations} parts.live
 * @param {import("../log.cjs").Log} parts.log
 * @returns {() => Promise<void>} Rebuilds the markdown and the open views and editors from the new `exports`
 */
function createViewAdopter({ slot, context, live, log }) {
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

module.exports = { createViewAdopter };
