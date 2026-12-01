// @ts-check
// Which files of the entrypoints folder are host entrypoints and which are webview pages, shared by the loader and the
// build.
"use strict";
const { existsSync, readdirSync } = require("node:fs");
const path = require("node:path");

const MODULE_EXTENSION = ".ts";
const FOLDER_ENTRY = `index${MODULE_EXTENSION}`;

/**
 * @typedef {object} HostEntrypoint
 * @property {string} name The file's or folder's name.
 * @property {string} file Absolute.
 */

/**
 * `<name>.ts` and `<name>/index.ts` are host entrypoints; a `<name>/<pageEntry>` is the page `<name>`. A file with a
 * further dot, such as `x.test.ts` or `x.d.ts`, and a folder with neither entry are left alone.
 * @param {{ root: string, folder: string, pageEntry: string }} parts
 * @returns {{ folder: string, hosts: HostEntrypoint[], pages: string[] }} Sorted by name
 */
function discoverEntrypoints({ root, folder, pageEntry }) {
  const directory = path.resolve(root, folder);
  /** @type {Map<string, string>} */
  const hosts = new Map();
  /** @type {string[]} */
  const pages = [];
  const entries = existsSync(directory) ? readdirSync(directory, { withFileTypes: true }) : [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (existsSync(path.join(file, pageEntry))) {
        pages.push(entry.name);
      }

      const index = path.join(file, FOLDER_ENTRY);
      if (existsSync(index)) {
        addHost({
          hosts,
          name: entry.name,
          file: index
        });
      }

      continue;
    }

    const name = path.basename(entry.name, MODULE_EXTENSION);
    const isModule = entry.name.endsWith(MODULE_EXTENSION) && !name.includes(".");
    if (isModule) {
      addHost({
        hosts,
        name,
        file
      });
    }
  }
  return {
    folder: directory,
    hosts: [...hosts]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([name, file]) => ({
        name,
        file
      })),
    pages: pages.sort()
  };
}

/** @param {{ hosts: Map<string, string>, name: string, file: string }} parts */
function addHost({ hosts, name, file }) {
  const other = hosts.get(name);
  if (other !== undefined) {
    throw new Error(`Two entrypoints are named ${name}: ${other} and ${file}`);
  }

  hosts.set(name, file);
}

module.exports = { discoverEntrypoints };
