// @ts-check
// Which running modules name a file of the extension's folder in their source, by which what reads it runs again
"use strict";
const { readFileSync } = require("node:fs");
const path = require("node:path");

/**
 * @typedef {object} NamingModule
 * @property {string} id Its id in the runner's graph
 * @property {string} file The file it was read from
 * @property {string} [code] What it runs, where there is no file system to read its source from
 */

/** What `module` is made of; nothing for a module of no source. @param {NamingModule} module */
function sourceOf({ file, code }) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return code ?? "";
  }
}

/** @param {{ modules: Iterable<NamingModule>, isNaming: (source: string) => boolean }} parts */
function idsWhere({ modules, isNaming }) {
  return [...modules].filter(module => isNaming(sourceOf(module))).map(({ id }) => id);
}

/**
 * The ids of the modules that name one of `files` by its base name.
 * @param {{ modules: Iterable<NamingModule>, files: string[] }} parts
 */
function modulesNaming({ modules, files }) {
  const names = files.map(file => path.basename(file));
  return idsWhere({
    modules,
    isNaming: source => names.some(name => source.includes(name))
  });
}

/**
 * The ids of the modules that name one of `files`; of those nothing names, the ones that name its folder as a string or
 * a part of a path, as one that puts the name together does.
 * @param {{ modules: Iterable<NamingModule>, files: string[] }} parts Paths from the extension folder, with `/`
 */
function modulesReading({ modules, files }) {
  const known = [...modules];
  const found = files.flatMap(file => {
    const named = modulesNaming({
      modules: known,
      files: [file]
    });
    const folder = path.posix.basename(path.posix.dirname(file));
    const isSettled = named.length > 0 || folder === ".";
    if (isSettled) {
      return named;
    }

    const quoted = new RegExp(`["'\`/]${folder.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}["'\`/]`, "u");
    return idsWhere({
      modules: known,
      isNaming: source => quoted.test(source)
    });
  });
  return [...new Set(found)];
}

module.exports = {
  modulesNaming,
  modulesReading
};
