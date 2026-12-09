// @ts-check
// Which files of the entrypoints folder are host entrypoints and which are webview pages, shared by the loader and the
// build.
"use strict";
const { existsSync, readdirSync } = require("node:fs");
const path = require("node:path");

/** A host entrypoint is a TypeScript module, with JSX or without. */
const MODULE_EXTENSIONS = [".ts", ".tsx"];
const FOLDER_ENTRY = "index";
/** The extension hosts an entrypoint can be limited to, by the part of its file name before `.ts`. */
const HostTarget = /** @type {const} */ ({
  /** Node, the extension host of the desktop and of a remote. */
  NODE: "node",
  /** A web worker, the extension host of vscode.dev, github.dev and Codespaces in the browser. */
  WEB: "web"
});
const TARGETS = Object.values(HostTarget);

/**
 * @typedef {object} HostEntrypoint
 * @property {string} name The file's or folder's name.
 * @property {string} file Absolute.
 * @property {Target} [target] The only extension host it runs in; both without one.
 */
/** @typedef {typeof HostTarget[keyof typeof HostTarget]} Target */

/**
 * `<name>.ts` and `<name>/index.ts`, or `.tsx`, are host entrypoints; a `<name>/<pageEntry>` is the page `<name>`. `.node.ts` and
 * `.web.ts` in place of `.ts` limit an entrypoint to that extension host, and one of each may share a name. A file with
 * any other further dot, such as `x.test.ts` or `x.d.ts`, and a folder with neither entry are left alone.
 * @param {{ root: string, folder: string, pageEntry: string, host?: Target | undefined }} parts Without `host`, the
 *   entrypoints of every extension host
 * @returns {{ folder: string, hosts: HostEntrypoint[], pages: string[] }} Sorted by name
 */
function discoverEntrypoints({ root, folder, pageEntry, host }) {
  const directory = path.resolve(root, folder);
  /** @type {HostEntrypoint[]} */
  const hosts = [];
  /** @type {string[]} */
  const pages = [];
  const entries = existsSync(directory) ? readdirSync(directory, { withFileTypes: true }) : [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (existsSync(path.join(file, pageEntry))) {
        pages.push(entry.name);
      }

      addFolderHosts({
        hosts,
        name: entry.name,
        folder: file
      });
      continue;
    }

    const extension = MODULE_EXTENSIONS.find(candidate => entry.name.endsWith(candidate));
    const named = extension ? nameOf(path.basename(entry.name, extension)) : null;
    if (named) {
      addHost({
        hosts,
        entrypoint: {
          ...named,
          file
        }
      });
    }
  }
  return {
    folder: directory,
    hosts: hosts
      .filter(
        entrypoint =>
          host === undefined ||
          runsOn({
            entrypoint,
            host
          })
      )
      .sort((first, second) => first.name.localeCompare(second.name) || first.file.localeCompare(second.file)),
    pages: pages.sort()
  };
}

/** The names a folder entrypoint's module may have, each with the extension host it is limited to. */
const FOLDER_ENTRIES = [undefined, ...TARGETS].flatMap(target =>
  MODULE_EXTENSIONS.map(extension => ({
    target,
    fileName: `${FOLDER_ENTRY}${target === undefined ? "" : `.${target}`}${extension}`
  }))
);

/**
 * The `index.ts`, `index.node.ts`, `index.web.ts` and their `.tsx` of an entrypoint's folder.
 * @param {{ hosts: HostEntrypoint[], name: string, folder: string }} parts
 */
function addFolderHosts({ hosts, name, folder }) {
  for (const { target, fileName } of FOLDER_ENTRIES) {
    const file = path.join(folder, fileName);
    if (existsSync(file)) {
      addHost({
        hosts,
        entrypoint: {
          name,
          file,
          ...(target && {
            target
          })
        }
      });
    }
  }
}

/**
 * The entrypoint a module file's name without `.ts` gives, if any.
 * @param {string} stem
 * @returns {{ name: string, target?: Target } | null}
 */
function nameOf(stem) {
  const [name = "", suffix, ...rest] = stem.split(".");
  if (suffix === undefined) {
    return {
      name
    };
  }

  const target = TARGETS.find(candidate => candidate === suffix);
  return name && target && rest.length === 0
    ? {
        name,
        target
      }
    : null;
}

/**
 * Whether the entrypoint runs in the extension host `host`.
 * @param {{ entrypoint: HostEntrypoint, host: Target }} parts
 */
function runsOn({ entrypoint: { target }, host }) {
  return target === undefined || target === host;
}

/** @param {{ hosts: HostEntrypoint[], entrypoint: HostEntrypoint }} parts */
function addHost({ hosts, entrypoint }) {
  const { name, file, target } = entrypoint;
  const other = hosts.find(
    candidate =>
      candidate.name === name &&
      (target === undefined ||
        runsOn({
          entrypoint: candidate,
          host: target
        }))
  );
  if (other !== undefined) {
    throw new Error(`Two entrypoints are named ${name}: ${other.file} and ${file}`);
  }

  hosts.push(entrypoint);
}

module.exports = {
  discoverEntrypoints,
  FOLDER_ENTRIES,
  HostTarget,
  MODULE_EXTENSIONS,
  runsOn
};
