// @ts-check
// What the runtime asks of `path` in a web worker, where every path is a module id: absolute, with `/`
"use strict";

/** @param {string} file */
function resolve(file) {
  return file.replaceAll("\\", "/");
}

/**
 * `path.relative`, for a file below `from`.
 * @param {...any} given Where from, then what
 * @returns {string}
 */
function relative(...given) {
  const [from, to] = given;
  return to.startsWith(`${from}/`) ? to.slice(from.length + 1) : to;
}

/** @param {string} file */
function basename(file) {
  return file.slice(file.lastIndexOf("/") + 1);
}

module.exports = {
  sep: "/",
  resolve,
  relative,
  basename,
  join: (/** @type {string[]} */ ...parts) => parts.join("/")
};
