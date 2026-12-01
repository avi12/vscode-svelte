// @ts-check
// Vite's logger, writing to the loader's output channel
"use strict";

/** @typedef {import("./log.cjs").Log} Log */

/**
 * Vite's messages, in the output channel instead of a terminal nobody sees.
 * @param {Log} log
 * @returns {import("vite").Logger}
 */
function createViteLogger(log) {
  /** @type {Set<string>} */
  const warnings = new Set();
  /** @type {WeakSet<object>} */
  const loggedErrors = new WeakSet();
  /** @type {import("vite").Logger} */
  const logger = {
    hasWarned: false,
    info: message => log(message),
    warn(message) {
      logger.hasWarned = true;
      log(message);
    },
    warnOnce(message) {
      if (warnings.has(message)) {
        return;
      }

      warnings.add(message);
      logger.warn(message);
    },
    error(message, errorOptions) {
      if (errorOptions?.error) {
        loggedErrors.add(errorOptions.error);
      }

      log(message);
    },
    clearScreen() {},
    hasErrorLogged: error => loggedErrors.has(error)
  };
  return logger;
}

module.exports = { createViteLogger };
