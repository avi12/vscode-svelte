import { isBuiltin } from "node:module";
import path from "node:path";

import type { Plugin } from "vite";

/** How the id Vite gives an import it stubs for the browser starts. */
const BROWSER_STUB = "__vite-browser-external";

/**
 * Stops a web bundle at an import of a Node builtin, naming the importing module: Vite would stub it with an empty
 * object, which fails only once the worker uses it. An installed package of the same name, such as `events`, is bundled.
 * @param root the extension folder, which the importer is named from
 */
export function nodeBuiltinsPlugin(root: string) {
  return {
    name: "vscode-svelte:node-builtins",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!isBuiltin(source)) {
        return undefined;
      }

      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true
      });
      if (resolved !== null && !resolved.id.startsWith(BROWSER_STUB)) {
        return resolved;
      }

      const from = importer === undefined ? "the entry" : path.relative(root, importer).replaceAll("\\", "/");
      return this.error(
        `${from} imports the Node builtin "${source}", which the web extension host (a web worker) does not have: ` +
          "use `vscode.workspace.fs`, `fetch` or a browser package, or import it only from code `browser` never reaches"
      );
    }
  } satisfies Plugin;
}
