// What a Vite config takes from this package, as `vscode-svelte/vite`. `svelte-check` and the editor's Svelte language
// server start the extension's Svelte in a process of their own, where the one thing of the extension that runs is that
// config. Nothing strips types there, so `vscode-dev release bin-modules` compiles this file and the one it imports
import { acceptLatestSyntax } from "./svelte-syntax.ts";

/**
 * A plugin for the pages' Vite config, by which `svelte-check` and the editor's Svelte language server take the
 * JavaScript in components that `dev` and `build` take: `using` and `await using`, with the same error for one at the
 * top level of a component.
 *
 * @example
 *   export default defineConfig({ plugins: [svelte(), latestSyntax()] });
 */
export function latestSyntax() {
  acceptLatestSyntax();
  return {
    // Its start says that it is none for `dev` to run on the pages
    name: "vite-plugin-svelte-latest-syntax"
  };
}
