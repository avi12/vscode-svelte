// Keeps the dependencies that need their own files out of a Node bundle
import { isBuiltin } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";

import { needsItsFiles } from "./detect.ts";
import { packageFolderOf, packageNameOf } from "./packages.ts";

/** A bare specifier: no relative or absolute path, virtual module, subpath import or protocol. */
const BARE_SPECIFIER = /^(?![./\\#\0])[^:?]+$/u;
/** Sources that only a bundler loads, as a linked package of a workspace may have. */
const TYPESCRIPT_FILE = /\.[cm]?tsx?$/u;

/** A dependency a bundle requires at run time. */
export interface ExternalDependency {
  /** The name it is required by. */
  name: string;
  /** Its installed folder. */
  folder: string;
}

/** What {@link externalsPlugin} works on. */
interface Externals {
  /** The packages the configuration names, whatever detection says of them. */
  listed: readonly string[];
  /**
   * Takes each dependency kept out, which the bundle then requires by name. Without it the bundle requires the
   * installed file itself, which only runs on this machine.
   */
  collect?: (dependency: ExternalDependency) => void;
  /** The bundle's format, which decides how it names an installed file; CommonJS when not given. */
  format?: ModuleFormat;
}

/** What {@link installedId} names. */
interface InstalledFile {
  file: string;
  format: ModuleFormat | undefined;
  /** How the bundler resolves it, its `kind` among them. */
  options: object;
}

/** The installed file as what asks for it can load it: `require` takes a path, an ES module's `import` a URL. */
function installedId({ file, format, options }: InstalledFile) {
  const isImported = format === ModuleFormat.ES && Object(options).kind !== "require-call";
  return isImported ? pathToFileURL(file).href : path.normalize(file);
}

/** A Vite plugin for a Node bundle: it keeps each such dependency a `require`. */
export function externalsPlugin({ listed, collect, format }: Externals) {
  const detected = new Map<string, Promise<boolean>>();
  function isExternal({ name, folder }: ExternalDependency) {
    const known = detected.get(folder) ?? needsItsFiles(folder);
    detected.set(folder, known);
    return listed.includes(name) ? true : known;
  }

  return {
    name: "vscode-svelte:externals",
    enforce: "pre",
    async resolveId(source, importer, options) {
      const isCandidate = BARE_SPECIFIER.test(source) && !isBuiltin(source) && source !== "vscode";
      // What is imported as text or JSON is data, which the bundle holds: a `require` of the file would run it
      const isData = options.attributes["type"] !== undefined;
      if (!isCandidate || isData) {
        return undefined;
      }

      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true
      });
      const isFile = resolved !== null && path.isAbsolute(resolved.id) && !TYPESCRIPT_FILE.test(resolved.id);
      if (!isFile) {
        return undefined;
      }

      const [file = ""] = resolved.id.split("?");
      const name = packageNameOf(source);
      const folder = packageFolderOf({
        file,
        name
      });
      if (
        folder === undefined ||
        !(await isExternal({
          name,
          folder
        }))
      ) {
        return undefined;
      }

      collect?.({
        name,
        folder
      });
      return {
        id:
          collect === undefined
            ? installedId({
                file,
                format,
                options
              })
            : source,
        external: true
      };
    }
  } satisfies Plugin;
}
