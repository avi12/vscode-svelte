// @ts-check
// VS Code caches an image by its URL and drops a file URL's query, so one edited in place stays as it was. A tree item
// gets a copy instead, under a folder named by the content
"use strict";
const { createHash } = require("node:crypto");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { isImageFile } = require("../live/kept/views/icon-files.cjs");

const COPIES_FOLDER = path.join(tmpdir(), "vscode-svelte-icons");
const HASH_LENGTH = 16;

/**
 * @param {object} parts
 * @param {{ file(path: string): any }} parts.uris  VS Code's `Uri`
 * @param {string} [parts.folder]  Where the copies are written
 * @returns {(item: any) => any} A tree item whose icon files are named by their content, the given one left as it is
 */
function createIconVersions({ uris, folder = COPIES_FOLDER }) {
  /** @param {string} file */
  function copyOf(file) {
    try {
      const content = readFileSync(file);
      const hash = createHash("sha256").update(content).digest("hex").slice(0, HASH_LENGTH);
      const copy = path.join(folder, hash, path.basename(file));
      if (!existsSync(copy)) {
        mkdirSync(path.dirname(copy), { recursive: true });
        writeFileSync(copy, content);
      }

      return uris.file(copy);
    } catch {
      // Such as a file not there; VS Code says so about the one the extension named
      return undefined;
    }
  }

  /** @param {any} icon  @returns {string | undefined} The file on disk it names, if it names one */
  function fileOf(icon) {
    if (typeof icon === "string") {
      return icon;
    }

    return icon?.scheme === "file" ? icon.fsPath : undefined;
  }

  /** @param {any} icon  A `Uri`, a path, or anything else VS Code takes for one */
  function versioned(icon) {
    const file = fileOf(icon);
    const isCopied = file !== undefined && path.isAbsolute(file) && isImageFile(file);
    return (isCopied ? copyOf(file) : undefined) ?? icon;
  }

  return item => {
    const icon = item?.iconPath;
    if (!icon) {
      return item;
    }

    const iconPath = icon.light
      ? {
          light: versioned(icon.light),
          dark: versioned(icon.dark)
        }
      : versioned(icon);
    // A copy: the extension may keep the item it returned
    return Object.assign(Object.create(Object.getPrototypeOf(item)), item, { iconPath });
  };
}

module.exports = { createIconVersions };
