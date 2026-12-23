import type { Plugin } from "vite";

/**
 * Compiles for `target` unless the project's configuration names one, which an inline `build.target` would override.
 * Vite's own default is of older browsers: it rewrites what every supported engine runs, and a rewritten regular
 * expression fails where a local variable is called `RegExp`.
 */
export function targetByDefault(target: readonly string[]) {
  return {
    name: "vscode-svelte:target-by-default",
    config: ({ build }) =>
      build?.target === undefined
        ? {
            build: {
              target: [...target]
            }
          }
        : null
  } satisfies Plugin;
}
