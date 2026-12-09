// @ts-check
// What the compiler reads and writes on disk: whether a path is a file, a file's digest, a stub
"use strict";
const { statSync } = require("node:fs");
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { sha256Hex } = require("./hash.cjs");
const { stubFileOf } = require("./stub-names.cjs");

/** @param {string} file */
function isFile(file) {
  return (
    path.isAbsolute(file) &&
    statSync(file, {
      throwIfNoEntry: false
    })?.isFile() === true
  );
}

/** @param {string} file */
async function digestOf(file) {
  return sha256Hex(await readFile(file).catch(() => ""));
}

/**
 * Writes the stub that holds `id`.
 * @param {{ stubFolder: string, id: string }} parts
 * @returns {Promise<string>} The stub's file
 */
async function writeStub({ stubFolder, id }) {
  const stub = stubFileOf({
    stubFolder,
    id
  });
  await writeFile(stub, id);
  return stub;
}

module.exports = {
  digestOf,
  isFile,
  writeStub
};
