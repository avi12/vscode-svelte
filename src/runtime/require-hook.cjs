// @ts-check
// A dependency in `node_modules` is run by Node, not by Vite, so its `require("vscode")` would reach VS Code's own
// API (and VS Code, seeing a file outside every installed extension, could not tell whose it is). This answers those
// requires with the live API; the module graph's hooks answer an ES module dependency's `import` the same way.
"use strict";
const { realpathSync } = require("node:fs");
const Module = require("node:module");
const path = require("node:path");

const DEPENDENCIES_FOLDER = "node_modules";

/**
 * Answers `require(specifier)` with `api` for the files under a `node_modules` folder of `root` or of a folder above
 * it, which is where the extension's own dependencies are installed; every other require is left alone.
 * @param {{ root: string, specifier: string, api: unknown }} parts
 * @returns {() => void} Stops answering
 */
function hookRequire({ root, specifier, api }) {
  const isDependencyFile = dependencyFiles(root);
  /**
   * Node's loader function, which every `require` goes through and VS Code itself patches.
   * @type {{ _load(...args: unknown[]): unknown }}
   */
  const loader = Object(Module);
  const previous = loader._load;
  let isActive = true;

  /**
   * @this {unknown}
   * @param {...unknown} args  The request, the requiring module and whether it is the main one
   */
  function load(...args) {
    const [request, parent] = args;
    const isAnswered = isActive && request === specifier && isDependency(parent);
    return isAnswered ? api : previous.apply(this, args);
  }

  /** @param {unknown} parent */
  function isDependency(parent) {
    const isFile =
      typeof parent === "object" && parent !== null && "filename" in parent && typeof parent.filename === "string";
    return isFile && isDependencyFile(String(parent.filename));
  }

  loader._load = load;
  return () => {
    isActive = false;

    // A patch made after this one calls it, so it stays in the chain, passing through
    if (loader._load === load) {
      loader._load = previous;
    }
  };
}

/**
 * Whether a file is under a `node_modules` folder of `root` or of a folder above it.
 * @param {string} root
 */
function dependencyFiles(root) {
  const folders = dependencyFolders(root);
  /** @param {string} file */
  return file => {
    const real = toRealPath(file);
    return folders.some(folder => {
      const relative = path.relative(folder, real);
      return !relative.startsWith("..") && !path.isAbsolute(relative);
    });
  };
}

/**
 * The `node_modules` folders of `root` and of every folder above it, as real paths.
 * @param {string} root
 */
function dependencyFolders(root) {
  let folder = toRealPath(root);
  const folders = [path.join(folder, DEPENDENCIES_FOLDER)];
  while (path.dirname(folder) !== folder) {
    folder = path.dirname(folder);
    folders.push(path.join(folder, DEPENDENCIES_FOLDER));
  }
  return folders.map(toRealPath);
}

/**
 * `file` with its links resolved, or as given when it is not on disk.
 * @param {string} file
 */
function toRealPath(file) {
  try {
    return realpathSync.native(file);
  } catch {
    return path.resolve(file);
  }
}

module.exports = {
  dependencyFiles,
  hookRequire
};
