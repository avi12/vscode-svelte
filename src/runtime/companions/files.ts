// The files by which the companions are followed. `vscode-dev` gets their names in the dev task's answer

/** The folder, in the installed or staged extension, that holds the companions and their plan. */
export const HOT_FOLDER = "vscode-svelte-hot";
/** The list the loader follows. */
export const PLAN_FILE = "plan.json";
/** The plan, from the extension's folder. */
export const PLAN_PATH = [HOT_FOLDER, PLAN_FILE] as const;
/** Beside the plan: the new bundles the host modules run. */
export const BUNDLES_FILE = "bundles.json";
/** Beside the plan: the new, changed and removed files the host modules may read from the extension's folder. */
export const ASSETS_FILE = "assets.json";
/** The profile's list of installed extensions. */
export const LIST_FILE = "extensions.json";
/** Beside the plan: written once the companions are listed, so activation may be left to its events. */
export const SEEDED_FILE = "seeded";
/** Beside the plan: written again and again while a window runs the loader. */
export const ACTIVE_FILE = "active";
/** What the version takes on for the moment the Extensions view is refreshed. */
export const REFRESH_SUFFIX = "-vscodesvelte";
/** The TypeScript proxy plugin, from vscode-svelte's folder. */
export const PROXY_MODULE = "src/runtime/companions/typescript-proxy.ts";
