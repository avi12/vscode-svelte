// VS Code caches an image by its URL and drops a file URL's query, so one edited in place stays as it was. A tree item
// gets a copy instead, under a folder named by the content

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { isImageFile } from "../live/kept/views/icon-files.ts";

const COPIES_FOLDER = path.join(tmpdir(), "vscode-svelte-icons");
const HASH_LENGTH = 16;

/** @returns A tree item whose icon files are named by their content, the given one left as it is */
export function createIconVersions({
  uris,
  folder = COPIES_FOLDER
}: {
  /** VS Code's `Uri` */
  uris: { file(path: string): any };
  /** Where the copies are written */
  folder?: string;
}): (item: any) => any {
  function copyOf(file: string) {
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

  /** @returns The file on disk it names, if it names one */
  function fileOf(icon: any): string | undefined {
    if (typeof icon === "string") {
      return icon;
    }

    return icon?.scheme === "file" ? icon.fsPath : undefined;
  }

  /** @param icon - A `Uri`, a path, or anything else VS Code takes for one */
  function versioned(icon: any) {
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
