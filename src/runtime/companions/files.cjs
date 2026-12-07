// @ts-check
// The files by which the companions are followed. `vscode-dev` names them the same
"use strict";

/** The plan, from the installed or staged extension's folder. */
const PLAN_PATH = /** @type {const} */ (["vscode-svelte-hot", "plan.json"]);
/** Beside the plan: the new bundles the host modules run. */
const BUNDLES_FILE = "bundles.json";
/** The profile's list of installed extensions. */
const LIST_FILE = "extensions.json";

module.exports = {
  PLAN_PATH,
  BUNDLES_FILE,
  LIST_FILE
};
