// @ts-check
// The files by which the companions are followed. `vscode-dev` gets their names in the dev task's answer
"use strict";

/** The folder, in the installed or staged extension, that holds the companions and their plan. */
const HOT_FOLDER = "vscode-svelte-hot";
/** The list the loader follows. */
const PLAN_FILE = "plan.json";
/** The plan, from the extension's folder. */
const PLAN_PATH = /** @type {const} */ ([HOT_FOLDER, PLAN_FILE]);
/** Beside the plan: the new bundles the host modules run. */
const BUNDLES_FILE = "bundles.json";
/** Beside the plan: the new, changed and removed files the host modules may read from the extension's folder. */
const ASSETS_FILE = "assets.json";
/** The profile's list of installed extensions. */
const LIST_FILE = "extensions.json";

module.exports = {
  HOT_FOLDER,
  PLAN_FILE,
  PLAN_PATH,
  BUNDLES_FILE,
  ASSETS_FILE,
  LIST_FILE
};
