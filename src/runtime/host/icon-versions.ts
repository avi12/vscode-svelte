// VS Code caches an image by its URL and drops a file URL's query, so one edited in place stays as it was. A tree item
// gets a copy instead, under a folder named by the content

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { isImageFile } from "#runtime/live/kept/views/icon-files.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isObject, isString } from "#runtime/shared/zod/shapes.ts";
import { hasMembers } from "#runtime/swap/stand-in.ts";

const COPIES_FOLDER = path.join(tmpdir(), "vscode-svelte-icons");
const HASH_LENGTH = 16;

/** An icon with each image file of it a `Uri`. */
type VersionedIcon<Icon, Uri> = Icon extends string
  ? Uri
  : Icon extends {
        light: unknown;
        dark: unknown;
      }
    ? {
        light: Uri;
        dark: Uri;
      }
    : Icon;
/** A tree item with its icon versioned. */
type VersionedItem<Item, Uri> = {
  [Key in keyof Item]: Key extends "iconPath" ? VersionedIcon<Item[Key], Uri> : Item[Key];
};

/** A `Uri` of a file on disk. */
const isFileUri = lazyGuard(z =>
  z.object({
    scheme: z.literal("file"),
    fsPath: z.string()
  })
);
/** An icon with one image per theme. */
const isThemedIcon = lazyGuard(z =>
  z.object({
    light: z.custom<unknown>(Boolean),
    dark: z.optional(z.unknown())
  })
);

/**
 * Makes what names the icon files of a tree item by their content.
 * @returns A tree item whose icon files are named by their content, the given one left as it is
 */
export function createIconVersions<Uri>({
  uris,
  folder = COPIES_FOLDER
}: {
  /** VS Code's `Uri` */
  uris: { file(path: string): Uri };
  /** Where the copies are written */
  folder?: string;
}) {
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

  /**
   * The file on disk an icon names, if it names one.
   * @returns The file on disk it names, if it names one
   */
  function fileOf(icon: unknown) {
    if (isString(icon)) {
      return icon;
    }

    return isFileUri(icon) ? icon.fsPath : undefined;
  }

  /**
   * The copy of an icon named by its content, or the icon as it is.
   * @param icon - A `Uri`, a path, or anything else VS Code takes for one
   */
  function versioned(icon: unknown) {
    const file = fileOf(icon);
    const isCopied = file !== undefined && path.isAbsolute(file) && isImageFile(file);
    return (isCopied ? copyOf(file) : undefined) ?? icon;
  }

  function versionedItem(item: unknown) {
    const icon = isObject(item) ? item["iconPath"] : undefined;
    const isIconless = !isObject(item) || !icon;
    if (isIconless) {
      return item;
    }

    const iconPath = isThemedIcon(icon)
      ? {
          light: versioned(icon.light),
          dark: versioned(icon.dark)
        }
      : versioned(icon);
    // A copy: the extension may keep the item it returned
    const copy: object = Object.create(Object.getPrototypeOf(item));
    return Object.assign(copy, item, { iconPath });
  }

  return <Item extends object>(item: Item) => {
    const versionedCopy: unknown = versionedItem(item);
    const isHandedOut = hasMembers<VersionedItem<Item, Uri>>(Object.keys(item));
    if (!isHandedOut(versionedCopy)) {
      throw new TypeError("No tree item to hand out");
    }

    return versionedCopy;
  };
}
