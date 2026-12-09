// @ts-check
// VS Code's list of the extensions installed in the running window's profile, which it watches: an entry added or
// removed there takes effect without a reload.
"use strict";
const { readFile, rename, rm, stat, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { Route, RouteError } = require("../route-failure.cjs");
const { LIST_FILE } = require("../files.cjs");

/** The folder of the profiles other than the default one, which the profile's global storage is under. */
const PROFILES_FOLDER = "profiles";
/** How long a lock may be held before its holder is taken to have ended, and how often it is asked for. */
const STALE_LOCK_MILLISECONDS = 5000;
const LOCK_POLL_MILLISECONDS = 25;
/** Windows refuses to replace a file while someone reads it, which VS Code does after each change. */
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const REPLACE_ATTEMPTS = 80;

/**
 * Where the list is: beside the installed extensions for the default profile, else in the profile's folder.
 * @param {{ extensionPath: string, globalStoragePath: string }} parts
 */
function listFile({ extensionPath, globalStoragePath }) {
  // <user data>/User/profiles/<profile>/globalStorage/<extension>
  const profile = path.dirname(path.dirname(globalStoragePath));
  const isProfile = path.basename(path.dirname(profile)) === PROFILES_FOLDER;
  return path.join(isProfile ? profile : path.dirname(extensionPath), LIST_FILE);
}

/** @typedef {{ identifier: { id: string }, location?: { path?: string } }} Entry */

/**
 * @param {unknown} entry
 * @returns {entry is Entry}
 */
function isEntry(entry) {
  return typeof Object(entry).identifier?.id === "string";
}

/**
 * The entries now.
 * @param {string} file
 * @returns {Promise<Entry[]>}
 * @throws {RouteError} When it is not the list this knows.
 */
async function readList(file) {
  let list;
  try {
    list = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new RouteError(Route.CONTRIBUTIONS, `cannot read ${file}: ${Object(error).message}`);
  }

  const isList = Array.isArray(list) && list.every(isEntry);
  if (!isList) {
    throw new RouteError(Route.CONTRIBUTIONS, `${file} is not a list of extensions`);
  }

  return list;
}

/**
 * Runs `task` while no other loader changes the list: each extension developed at once, in each window, has one.
 * @param {{ file: string, task: () => Promise<void> }} parts
 */
async function locked({ file, task }) {
  const lock = `${file}.vscode-svelte-lock`;
  for (;;) {
    try {
      await writeFile(lock, "", { flag: "wx" });
      break;
    } catch (error) {
      if (Object(error).code !== "EEXIST") {
        throw error;
      }
    }

    const held = await stat(lock).catch(() => undefined);
    if (held && Date.now() - held.mtimeMs > STALE_LOCK_MILLISECONDS) {
      await rm(lock, { force: true });
    }

    await delay(LOCK_POLL_MILLISECONDS);
  }

  try {
    await task();
  } finally {
    await rm(lock, { force: true });
  }
}

/** @param {{ from: string, to: string }} parts */
async function replace({ from, to }) {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const isGivenUp = attempt === REPLACE_ATTEMPTS || !BUSY_CODES.has(Object(error).code);
      if (isGivenUp) {
        await rm(from, { force: true });
        throw error;
      }
    }

    await delay(LOCK_POLL_MILLISECONDS);
  }
}

/**
 * Replaces the list whole, so VS Code never reads half of it; writes nothing when `change` changes nothing.
 * @param {{ file: string, change: (list: Entry[]) => Entry[] }} parts
 */
function changeList({ file, change }) {
  return locked({
    file,
    async task() {
      const list = await readList(file);
      const next = JSON.stringify(change(list));
      if (next === JSON.stringify(list)) {
        return;
      }

      const partial = `${file}.vscode-svelte-${process.pid}`;
      await writeFile(partial, next);
      await replace({
        from: partial,
        to: file
      });
    }
  });
}

module.exports = {
  changeList,
  listFile,
  readList
};
