// @ts-check
// A server runs from a copy of its binary: Windows locks a running executable, which would stop `cargo` from building
// the next one while `dev` serves
"use strict";
const { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const FOLDER = path.join(tmpdir(), "vscode-svelte-servers");

/** @param {string} file */
function removeUnlessRunning(file) {
  try {
    rmSync(file, { force: true });
  } catch {
    // A server runs it
  }
}

/**
 * The copy of `binary` as it is now, made when missing; older copies nothing runs are removed.
 * @param {{ binary: string, folder?: string }} parts
 */
function runnableCopy({ binary, folder = FOLDER }) {
  const { size, mtimeMs } = statSync(binary);
  const { name, ext } = path.parse(binary);
  const copy = path.join(folder, `${name}-${Math.trunc(mtimeMs)}-${size}${ext}`);
  if (existsSync(copy)) {
    return copy;
  }

  mkdirSync(folder, { recursive: true });
  for (const other of readdirSync(folder)) {
    if (other.startsWith(`${name}-`)) {
      removeUnlessRunning(path.join(folder, other));
    }
  }
  // Renamed into place, so no one runs a half written copy
  const partial = `${copy}.${process.pid}`;
  copyFileSync(binary, partial);
  renameSync(partial, copy);
  return copy;
}

module.exports = { runnableCopy };
