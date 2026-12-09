// @ts-check
// What the loader and the plugin sidecar say to each other over their IPC channel
"use strict";

/**
 * @typedef {object} Compile One module for the plugins.
 * @property {number} requestId Repeated by the answer.
 * @property {string} id The module as the server names it.
 * @property {string} source Its file's text.
 */
/**
 * @typedef {object} Compiled What the plugins made of a module.
 * @property {string | null} code ESM JavaScript, or none for a file no plugin touched that is no script.
 * @property {boolean} [isStylesheet] Whether the code is CSS, as it is of the pages' stylesheets.
 * @property {string[]} inputs The other files it was made from, as absolute paths.
 * @property {string} [error] Why there is no code.
 * @property {boolean} [isHandled] Whether a plugin's hook of an edit took the change on itself.
 */
/** @typedef {{ event: string, data?: unknown }} HotPayload A custom event of `import.meta.hot`. */
/** @typedef {(Compiled & { requestId: number }) | { isConfigChanged: true } | { hot: HotPayload }} SidecarMessage */
/** @typedef {Compile | { hot: HotPayload } | { isClosing: true }} LoaderMessage */
/**
 * @typedef {object} SidecarParts What the sidecar is started with.
 * @property {string} root The extension folder, or the pages' with `isPages`.
 * @property {string} packageFolder vscode-svelte's folder, whose Vite and lexer run.
 * @property {string | undefined} configFile The Vite config, where there is one.
 * @property {string} stubFolder Where the modules that are no file get one.
 * @property {boolean} [isPages] Whether the modules are the pages', whose stylesheets and workers it compiles too.
 * @property {string} [viteFolder] Where Vite is installed, if not in `packageFolder`.
 * @property {string} [sourceRoot] The folder whose sources a virtual stylesheet is made of, if not `root`.
 */

module.exports = {};
