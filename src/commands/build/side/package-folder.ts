// `import { folder } from "<package>?folder"` in a renderer or preview script: the URL of the package's files, which are
// copied beside the bundle. A webview runs one file, so what a dependency reads next to itself needs this
import { cpSync, readdirSync } from "node:fs";
import path from "node:path";

import type { Plugin } from "vite";

import { findDependency, MODULES_FOLDER, packageNameOf } from "#commands/build/externals/packages.ts";
import { ModuleFormat } from "#commands/build/format.ts";

import type { BuildRecord } from "./plugins.ts";

const QUERY = "?folder";
const PREFIX = "\0vscode-svelte:folder:";

/** How a script of each format knows its own URL. */
const OWN_URL = {
  [ModuleFormat.ES]: "import.meta.url",
  [ModuleFormat.IIFE]: "document.currentScript.src"
} as const;

/** Every file below `folder`, from it, with forward slashes. */
function filesOf(folder: string) {
  return readdirSync(folder, {
    recursive: true,
    withFileTypes: true
  })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

/**
 * Answers `?folder` imports of a bundle written to `folder` (from `root`) in `format`, and records what it copies.
 */
export function packageFolderPlugin({
  root,
  folder,
  format,
  record
}: {
  root: string;
  folder: string;
  format: keyof typeof OWN_URL;
  record: BuildRecord;
}) {
  return {
    name: "vscode-svelte:package-folder",
    enforce: "pre",
    resolveId(id, importer) {
      if (!id.endsWith(QUERY)) {
        return undefined;
      }

      const specifier = id.slice(0, -QUERY.length);
      const isPackage = packageNameOf(specifier) === specifier && !specifier.startsWith(".");
      if (!isPackage) {
        this.error(`"${id}" must name a package, such as "some-package${QUERY}"`);
      }

      const found = findDependency({
        name: specifier,
        from: importer ? path.dirname(importer) : root
      });
      if (found === undefined) {
        this.error(`${specifier} is not installed`);
      }

      return `${PREFIX}${specifier}\n${found}`;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) {
        return undefined;
      }

      const [name = "", source = ""] = id.slice(PREFIX.length).split("\n");
      const target = `${folder}/${MODULES_FOLDER}/${name}`;
      // Its own dependencies are no files of it
      cpSync(source, path.join(root, target), {
        recursive: true,
        dereference: true,
        filter: file => path.relative(source, file) !== MODULES_FOLDER
      });
      for (const file of filesOf(path.join(root, target))) {
        record.outputs.add(`${target}/${file}`);
      }
      const relative = JSON.stringify(`./${MODULES_FOLDER}/${name}/`);
      return `const own = ${OWN_URL[format]};\nexport const folder = new URL(${relative}, own).href;\n`;
    }
  } satisfies Plugin;
}
