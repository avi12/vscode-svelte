// How Vite's CSS plugin finds what an `@import` names. It has a resolver of its own, which remembers that a file was not
// there and is told of no change, so a stylesheet that named one before it was written stayed broken
import type { Plugin, ResolvedConfig } from "vite";

/** A plugin that has that resolver made anew after each `forget`. */
export function createSheetResolver() {
  let age = 0;
  return {
    plugin: {
      name: "vscode-svelte:sheet-resolver",
      configResolved(config) {
        const create = config.createResolver.bind(config);

        function createResolver(...[options]: Parameters<ResolvedConfig["createResolver"]>) {
          let resolve = create(options);
          let madeAt = age;
          return (...request: Parameters<typeof resolve>) => {
            if (madeAt !== age) {
              resolve = create(options);
              madeAt = age;
            }

            return resolve(...request);
          };
        }

        Object.assign(config, { createResolver });
      }
    } satisfies Plugin,
    /** Called when a file came or went. */
    forget() {
      age += 1;
    }
  };
}
