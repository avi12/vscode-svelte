// @ts-check
// The `@/` alias of the extension folder, one definition for the host modules and the pages, in development and builds
"use strict";
const path = require("node:path");

/**
 * Vite's `resolve.alias` entries that make `@/` the extension folder, or none for an extension that maps `@/` itself.
 * @param {{ root: string, isEnabled: boolean }} parts
 */
function rootAliases({ root, isEnabled }) {
  return isEnabled
    ? [
        {
          find: /^@(?=\/)/,
          replacement: path.resolve(root).replaceAll("\\", "/")
        }
      ]
    : [];
}

module.exports = { rootAliases };
