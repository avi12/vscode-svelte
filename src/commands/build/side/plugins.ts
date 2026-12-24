// The Vite plugins of the bundles beside the host modules and pages
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Plugin } from "vite";

import { importedFileOf } from "#shared/vite/import-attributes.ts";

/** The module the extension host provides, which no other process or webview has. */
const VSCODE_MODULE = "vscode";
const HASH_LENGTH = 16;
/** What Vite wraps each `import()` of a page in: it loads the chunk's stylesheets first, and needs a `window`. */
const PRELOAD_HELPER = "\0vite/preload-helper.js";
/** A name in a comment counts too, which does no harm where the files of a build are only watched. */
const NAMED_FILE = /\b(?:URL|resolve)\(\s*(?<quote>["'`])(?<name>[^"'`$\n]+)\k<quote>/gu;

/** Names a version of a file by its contents. */
export function hashOf(content: string) {
  return createHash("sha1").update(content).digest("hex").slice(0, HASH_LENGTH);
}

/** What the builds of a run were made from and wrote. */
export interface BuildRecord {
  inputs: Set<string>;
  /** From the extension folder. */
  outputs: Set<string>;
}

/** The files that a module names from its own place, by `new URL("./file", import.meta.url)` or `import.meta.resolve`. */
function namedFilesIn({ code, own }: { code: string; own: string }) {
  return Array.from(code.matchAll(NAMED_FILE), ({ groups }) => {
    const url = URL.parse(groups?.["name"] ?? "", pathToFileURL(own));
    return url?.protocol === "file:" ? fileURLToPath(url) : "";
  }).filter(file => statSync(file, { throwIfNoEntry: false })?.isFile());
}

/** Notes each source file and each written file of a build whose output folder is `folder`. */
export function recordPlugin({ record, folder }: { record: BuildRecord; folder: string }) {
  return {
    name: "vscode-svelte:record",
    enforce: "post",
    transform: {
      // As it is written: what such a name becomes says nothing of the file, which is no module
      order: "pre",
      filter: {
        code: /\bimport\.meta\b/u
      },
      handler(code, id) {
        const [own = ""] = id.split("?");
        if (path.isAbsolute(own)) {
          for (const file of namedFilesIn({
            code,
            own
          })) {
            record.inputs.add(file);
          }
        }
      }
    },
    buildEnd() {
      for (const id of this.getModuleIds()) {
        const [file = ""] = importedFileOf(id).split("?");
        if (path.isAbsolute(file)) {
          record.inputs.add(path.normalize(file));
        }
      }
    },
    generateBundle(_options, bundle) {
      for (const file of Object.keys(bundle)) {
        record.outputs.add(`${folder}/${file}`);
      }
    }
  } satisfies Plugin;
}

/** Leaves each `import()` as it is: a bundle of one file has nothing to load before a part of it. */
export function noPreloadPlugin() {
  return {
    name: "vscode-svelte:no-preload",
    enforce: "pre",
    load: id => (id === PRELOAD_HELPER ? "export const __vitePreload = load => load();\n" : undefined)
  } satisfies Plugin;
}

/** Refuses `import ... from "vscode"` outside the extension host, where it would fail only once run. */
export function noVscodePlugin(entry: string) {
  return {
    name: "vscode-svelte:no-vscode",
    enforce: "pre",
    resolveId(id, importer) {
      if (id === VSCODE_MODULE) {
        this.error(`${entry} imports "vscode" (in ${importer}), which only the extension host provides`);
      }

      return undefined;
    }
  } satisfies Plugin;
}

/** Refuses a value import of `typescript`, which would bundle a second TypeScript beside the one tsserver passes. */
export function noTypeScriptPlugin(entry: string) {
  return {
    name: "vscode-svelte:no-typescript",
    enforce: "pre",
    resolveId(id, importer) {
      if (id === "typescript" || id.startsWith("typescript/")) {
        this.error(
          `${entry} imports the values of "${id}" (in ${importer}): use \`import type\`, and the \`typescript\` ` +
            "that `create` is given"
        );
      }

      return undefined;
    }
  } satisfies Plugin;
}

/** Refuses a stylesheet a renderer's script would silently go without: VS Code links none for a renderer. */
export function noStylesheetPlugin(entry: string) {
  return {
    name: "vscode-svelte:no-stylesheet",
    enforce: "post",
    generateBundle(_options, bundle) {
      if (Object.keys(bundle).some(file => file.endsWith(".css"))) {
        this.error(
          `${entry} imports a stylesheet, which VS Code does not load for a renderer: import it with ?inline and add ` +
            "it to the element"
        );
      }
    }
  } satisfies Plugin;
}

/** Modules that are no files, by id. */
export function virtualPlugin(modules: ReadonlyMap<string, string>) {
  return {
    name: "vscode-svelte:virtual",
    resolveId: id => (modules.has(id) ? `\0${id}` : undefined),
    load: id => (id.startsWith("\0") ? modules.get(id.slice(1)) : undefined)
  } satisfies Plugin;
}
