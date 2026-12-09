// @ts-check
// The shapes a session is started with and answers with; types only, so the session's own module holds its logic
"use strict";

/** @typedef {import("../core.cjs").Core} Core */
/**
 * @typedef {object} Change What a signal says of a change of the runtime
 * @property {string[]} modules The changed ones, from the runtime's folder
 * @property {boolean} [isRestartNeeded] Whether the host modules must start anew as well; what a signal sends before `restart`
 * @property {import("../changes/plan.cjs").RestartRequest} [restart] The same, with its reason
 */
/**
 * @typedef {object} Startup
 * @property {import("../../native/options.cjs").LoaderOptions} options  As the installed entry or the last signal gave them
 * @property {import("../generations.cjs").ExtensionContext} context  The one VS Code activated the extension with
 * @property {import("../../swap/public-api.cjs").ApiSlot} exports  Where the extension's `exports` live
 * @property {(change: Change) => void} replace  Hands over to the session of the modules as they are on disk now
 * @property {Core | undefined} [handed]  What the previous session left running
 */
/**
 * @typedef {object} Session
 * @property {(message: string) => void} log  Writes to the output channel
 * @property {(change: Change) => Promise<Core | undefined>} release  Ends this session's code, leaving running what the
 *   change does not touch, which it returns
 * @property {() => Promise<void>} stop  Ends everything
 */

module.exports = {};
