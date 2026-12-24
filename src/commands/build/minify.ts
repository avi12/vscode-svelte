import type { Plugin } from "vite";

/** Minifies unless the project's configuration says otherwise: an inline `build.minify` would override the file's. */
export function minifyByDefault() {
  return {
    name: "vscode-svelte:minify-by-default",
    config: ({ build }) =>
      build?.minify === undefined
        ? {
            build: {
              minify: true
            }
          }
        : null
  } satisfies Plugin;
}
