// @ts-check
// The server drops the query of an import it does not answer itself (all but `?raw` and `?url`), so a source that has
// one has to be compiled by the host, which keeps it
"use strict";
const { readdirSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { ImportQuery } = require("../modules/compile.cjs");

const QUERIES = Object.values(ImportQuery)
  .filter(query => query !== ImportQuery.URL)
  .join("|");
const QUERIED_IMPORT = new RegExp(`(?:\\bfrom|\\bimport\\s*\\(?)\\s*["'][^"'\\n]*\\?(?:${QUERIES})\\b`, "u");
const SCRIPT = /\.[cm]?[jt]sx?$/u;
/** Folders that hold no source of the extension, dotted ones besides. */
const SKIPPED = new Set(["node_modules", "out", "dist"]);

/** Whether the file imports with such a query. @param {string} file */
function hasQueriedImport(file) {
  const [onDisk = ""] = file.split("?");
  if (!SCRIPT.test(onDisk)) {
    return false;
  }

  try {
    return QUERIED_IMPORT.test(readFileSync(onDisk, "utf8"));
  } catch {
    // Removed since it was named
    return false;
  }
}

/** Whether any source under `folder` does. @param {string} folder @returns {boolean} */
function hasQueriedImports(folder) {
  return readdirSync(folder, { withFileTypes: true }).some(entry => {
    const file = path.join(folder, entry.name);
    if (!entry.isDirectory()) {
      return hasQueriedImport(file);
    }

    return !entry.name.startsWith(".") && !SKIPPED.has(entry.name) && hasQueriedImports(file);
  });
}

module.exports = {
  hasQueriedImport,
  hasQueriedImports
};
