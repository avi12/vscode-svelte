import type { Plugin } from "vite";

import { BLOCK_COMMENT } from "./comments.ts";
import { isInProject, projectFile } from "./project-files.ts";

/** An import for its effect alone, at the start of a statement; one in a string is no file, or does no harm. */
const BARE_IMPORT = new RegExp(
  String.raw`(?:^|;)(?:\s|${BLOCK_COMMENT})*import(?:\s|${BLOCK_COMMENT})*(?<quote>["'])(?<source>[^"'\n]+)\k<quote>`,
  "gmu"
);
const DEPENDENCY = /[\\/]node_modules[\\/]/u;

/**
 * Keeps what a project imports for its effect alone, such as a polyfill of its own: `import "./polyfill.ts"`.
 * `"sideEffects": false` in its `package.json` would have the bundler drop that import without a word, though the flag
 * speaks to those who install a package, and an extension is installed by nobody. Any other import, and every
 * dependency, is shaken as the flag says.
 */
export function ownEffects(root: string) {
  function isOwn(id: string) {
    const file = projectFile({
      root,
      id
    });
    return isInProject(file) && !DEPENDENCY.test(id);
  }

  const kept = new Set<string>();
  return {
    name: "vscode-svelte:own-effects",
    transform: {
      order: "post",
      filter: {
        code: /\bimport\s*(?:["']|\/\*)/u
      },
      async handler(code, id) {
        for (const { groups } of code.matchAll(BARE_IMPORT)) {
          const resolved = await this.resolve(groups?.["source"] ?? "", id);
          const isKept = resolved !== null && isOwn(resolved.id);
          if (isKept) {
            kept.add(resolved.id);
          }
        }
      }
    },
    buildEnd() {
      for (const id of kept) {
        const module = this.getModuleInfo(id);
        // A stylesheet's says "no-treeshake", which keeps more
        if (module?.moduleSideEffects === false) {
          module.moduleSideEffects = true;
        }
      }
    }
  } satisfies Plugin;
}
