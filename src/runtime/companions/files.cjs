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
/** Beside the plan: written once the companions are listed, so activation may be left to its events. */
const SEEDED_FILE = "seeded";
/** Beside the plan: written again and again while a window runs the loader. */
const ACTIVE_FILE = "active";
/** What the version takes on for the moment the Extensions view is refreshed. */
const REFRESH_SUFFIX = "-vscodesvelte";
/** The TypeScript proxy plugin, from vscode-svelte's folder. */
const PROXY_MODULE = "src/runtime/companions/typescript-proxy.cjs";

module.exports = {
  HOT_FOLDER,
  PLAN_FILE,
  PLAN_PATH,
  BUNDLES_FILE,
  ASSETS_FILE,
  LIST_FILE,
  SEEDED_FILE,
  ACTIVE_FILE,
  REFRESH_SUFFIX,
  PROXY_MODULE
};
