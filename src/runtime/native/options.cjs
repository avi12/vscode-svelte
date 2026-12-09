// @ts-check
// What the installer writes into the extension's entry, and what a runner of the host modules is started with
"use strict";

/** The editor API's specifier: VS Code answers it per extension, so it never resolves on disk. */
const VSCODE_SPECIFIER = "vscode";

/**
 * What the installer writes into the extension's entry.
 * @typedef {object} LoaderOptions
 * @property {string} root The extension folder.
 * @property {string} packageFolder vscode-svelte's folder, whose dependencies the runner imports.
 * @property {string} entrypointsFolder The entrypoints folder, relative to the extension folder.
 * @property {string} pageEntry A webview page's entry file in its entrypoint folder.
 * @property {boolean} rootAlias Whether `@/` imports resolve from the extension folder.
 * @property {ReadonlyArray<readonly [string, string]>} [aliases] The host Vite config's aliases, each to an absolute path.
 * @property {ReadonlyArray<readonly [string, string]>} [defines] The host Vite config's `define`, each name with the
 *   expression that replaces it.
 * @property {string} [pluginConfig] The host Vite config, when it has plugins, which then run over each host module.
 * @property {number} [maxOperationMinutes] How long an operation of a swapped-out generation may run, in minutes.
 * @property {string} swapMessage Passed on to the live API.
 * @property {string} originGlobal The name the host modules read `origin` by.
 * @property {string} origin Where the webviews are served.
 * @property {string} serverBinary The `vscode-hot` executable that serves the host modules.
 * @property {string} [relayBinary] The `vscode-relay` executable that owns their web requests.
 */

/**
 * What a runner is started with.
 * @typedef {object} RunnerParts
 * @property {LoaderOptions} options What the installer wrote.
 * @property {unknown} api What host modules get for `import ... from "vscode"`.
 * @property {typeof globalThis.fetch} [fetch] What host modules' bare `fetch` is.
 * @property {import("../live/handles/registry.cjs").Handles} [handles] Notes their timers.
 * @property {import("../host/log.cjs").Log} log Writes to the output channel.
 * @property {(ids: string[]) => Promise<void>} onEdited Called with the module ids an edit touched; resolves once
 *   they are applied.
 * @property {() => void} onReconfigured Called when this runner's configuration is out of date.
 */

module.exports = { VSCODE_SPECIFIER };
