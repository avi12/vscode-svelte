import { existsSync } from "node:fs";
import path from "node:path";

import type { Plugin } from "vite";

/** The names `@sveltejs/vite-plugin-svelte` and the pages' development server look for. */
const SVELTE_CONFIGS = ["js", "ts", "mjs", "mts"].map(extension => `svelte.config.${extension}`);

/** What {@link pagesRoot} works on. */
interface PagesRoot {
  /** The extension's folder. */
  root: string;
  /** The folder of the pages, `entrypoints`. */
  pagesFolder: string;
}

/**
 * Makes the pages' folder Vite's root once `@sveltejs/vite-plugin-svelte` has looked for a `svelte.config.*` in the
 * root given to Vite, which is the extension's folder: the one place `dev` reads it from too. The plugin looks as Vite
 * asks for its config, and that is before this one, as Vite puts a project's own plugins first.
 */
export function pagesRoot({ root, pagesFolder }: PagesRoot) {
  const misplaced = SVELTE_CONFIGS.map(name => path.join(pagesFolder, name)).find(existsSync);
  if (misplaced !== undefined) {
    const file = path.relative(root, misplaced).replaceAll("\\", "/");
    throw new Error(`${file} is not read: move it beside package.json, where both dev and build look for it`);
  }

  return {
    name: "vscode-svelte:pages-root",
    enforce: "pre",
    config: () => ({ root: pagesFolder })
  } satisfies Plugin;
}
