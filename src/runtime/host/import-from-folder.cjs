// @ts-check
// A package as the loader runs it: the copy installed for vscode-svelte, not for the installed extension
"use strict";
const { pathToFileURL } = require("node:url");

/**
 * Imports a package from a folder.
 * @param {{ specifier: string, folder: string }} parts
 */
function importFromFolder({ specifier, folder }) {
  const file = require.resolve(specifier, { paths: [folder] });
  return import(pathToFileURL(file).href);
}

module.exports = { importFromFolder };
