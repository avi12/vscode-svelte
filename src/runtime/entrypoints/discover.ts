// Which files of the entrypoints folder are host entrypoints and which are webview pages, shared by the loader and the
// build.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { ENTRYPOINT_SUFFIXES } from "./suffixes.ts";

/** A host entrypoint is a TypeScript module, with JSX or without. */
export const MODULE_EXTENSIONS = [".ts", ".tsx"];
const FOLDER_ENTRY = "index";
/** The extension hosts an entrypoint can be limited to, by the part of its file name before `.ts`. */
export const HostTarget = {
  /** Node, the extension host of the desktop and of a remote. */
  NODE: "node",
  /** A web worker, the extension host of vscode.dev, github.dev and Codespaces in the browser. */
  WEB: "web"
} as const;
const TARGETS = Object.values(HostTarget);

/** One entrypoint found among the extension's files. */
export interface HostEntrypoint {
  /** The file's or folder's name. */
  name: string;
  /** Absolute. */
  file: string;
  /** The only extension host it runs in; both without one. */
  target?: Target;
}
/** An extension host an entrypoint can be limited to. */
export type Target = (typeof HostTarget)[keyof typeof HostTarget];

/**
 * `<name>.<kind>.ts` and `<name>.<kind>/index.ts`, or `.tsx`, are host entrypoints, `<kind>` being one of
 * `ENTRYPOINT_SUFFIXES` (`greet.command.ts`); the kind may be left out (`<name>.ts`, `<name>/index.ts`). A `<name>/<pageEntry>`
 * is the page `<name>`. `.node.ts` and `.web.ts` after the kind limit an entrypoint to that extension host, and one of
 * each may share a name. A file with any other further dot, such as `x.test.ts` or `x.d.ts`, and a folder with neither
 * entry are left alone.
 * @param parts - Without `host`, the
 * entrypoints of every extension host
 * @returns Sorted by name
 */
export function discoverEntrypoints({
  root,
  folder,
  pageEntry,
  host
}: {
  root: string;
  folder: string;
  pageEntry: string;
  host?: Target | undefined;
}) {
  const directory = path.resolve(root, folder);

  const hosts: HostEntrypoint[] = [];

  const pages: string[] = [];
  const entries = existsSync(directory) ? readdirSync(directory, { withFileTypes: true }) : [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (existsSync(path.join(file, pageEntry))) {
        pages.push(entry.name);
      }

      const folderName = nameOf(entry.name);
      addFolderHosts({
        hosts,
        name: folderName?.name ?? entry.name,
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
export const FOLDER_ENTRIES = [undefined, ...TARGETS].flatMap(target =>
  MODULE_EXTENSIONS.map(extension => ({
    target,
    fileName: `${FOLDER_ENTRY}${target === undefined ? "" : `.${target}`}${extension}`
  }))
);

/** The `index.ts`, `index.node.ts`, `index.web.ts` and their `.tsx` of an entrypoint's folder. */
function addFolderHosts({ hosts, name, folder }: { hosts: HostEntrypoint[]; name: string; folder: string }) {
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

/** The entrypoint a module file's name without `.ts` gives, if any: `<name>[.<kind>][.<target>]`. */
function nameOf(stem: string) {
  const parts = stem.split(".");
  const target = TARGETS.find(candidate => candidate === parts.at(-1));
  if (target !== undefined) {
    parts.pop();
  }

  const last = parts.at(-1) ?? "";
  const isKind = parts.length > 1 && ENTRYPOINT_SUFFIXES.includes(last);
  if (isKind) {
    parts.pop();
  }

  const name = parts.join(".");
  const isEntrypoint = name !== "" && !name.includes(".");
  if (!isEntrypoint) {
    return null;
  }

  return target === undefined
    ? {
        name
      }
    : {
        name,
        target
      };
}

/** Whether the entrypoint runs in the extension host `host`. */
export function runsOn({ entrypoint: { target }, host }: { entrypoint: HostEntrypoint; host: Target }) {
  return target === undefined || target === host;
}

function addHost({ hosts, entrypoint }: { hosts: HostEntrypoint[]; entrypoint: HostEntrypoint }) {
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
