// @ts-check
// The pure parts of a module id: a path with forward slashes, and an id split into its file and query
"use strict";

/** @param {string} file */
function slashed(file) {
  return file.replaceAll("\\", "/");
}

/**
 * @param {string} id
 * @returns {[string, string]} The part before the first `?` and the part after it
 */
function splitQuery(id) {
  const start = id.indexOf("?");
  return start < 0 ? [id, ""] : [id.slice(0, start), id.slice(start + 1)];
}

module.exports = {
  slashed,
  splitQuery
};
