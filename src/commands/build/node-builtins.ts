import { isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import { findDependency, packageNameOf } from "#commands/build/externals/packages.ts";
import { WEB_BUILTINS } from "#runtime/web/builtins.ts";
import { projectFile } from "#shared/vite/project-files.ts";

/** How the id Vite gives an import it stubs for the browser starts. */
const BROWSER_STUB = "__vite-browser-external";

/**
 * Answers the builtins {@link WEB_BUILTINS} names, and stops a web bundle at an import of any other, naming the importing module: Vite would stub it with an empty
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

      const name = source.replace(/^node:/u, "");
      const answered = Object.entries(WEB_BUILTINS).find(([builtin]) => builtin === name)?.[1];
      // Asked only where it can lead to a package: Vite warns of each builtin that it finds none for
      const isInstalled =
        name === source &&
        findDependency({
          name: packageNameOf(name),
          from: importer === undefined ? root : path.dirname(importer)
        }) !== undefined;
      if (answered === undefined || isInstalled) {
        const resolved = await this.resolve(source, importer, {
          ...options,
          skipSelf: true
        });
        if (resolved !== null && !resolved.id.startsWith(BROWSER_STUB)) {
          return resolved;
        }
      }

      if (answered !== undefined) {
        // From vscode-svelte's own dependencies, which the extension need not install
        return this.resolve(fileURLToPath(import.meta.resolve(answered)), importer, {
          ...options,
          skipSelf: true
        });
      }

      const from =
        importer === undefined
          ? "the entry"
          : projectFile({
              root,
              id: importer
            });
      return this.error(
        `${from} imports the Node builtin "${source}", which the web extension host (a web worker) does not have. ` +
          `Either split the code: move what needs it to \`<name>.node.ts\` and give the web host a \`<name>.web.ts\` entrypoint with a fallback; ` +
          `or replace it: use \`vscode.workspace.fs\`, \`fetch\`, or install a browser package of the same name (an installed package is bundled in place of the builtin)`
      );
    }
  } satisfies Plugin;
}
