// @ts-check
// A module that is no file is served as a stub, a file that holds its id; this names it
"use strict";
const path = require("node:path");
const { sha256Hex } = require("./hash.cjs");
const { slashed } = require("./module-ids.cjs");

const STUB_SUFFIX = ".vite-virtual";
const STUB_NAME_LENGTH = 16;

/** @param {string} id */
function stubNameOf(id) {
  return sha256Hex(id).slice(0, STUB_NAME_LENGTH) + STUB_SUFFIX;
}

/**
 * @param {{ stubFolder: string, id: string }} parts
 * @returns {string} The stub's file, with forward slashes
 */
function stubFileOf({ stubFolder, id }) {
  return slashed(path.join(stubFolder, stubNameOf(id)));
}

/** @param {string} file */
function isStub(file) {
  return file.endsWith(STUB_SUFFIX);
}

module.exports = {
  isStub,
  STUB_SUFFIX,
  stubFileOf,
  stubNameOf
};
