import type { Plugin } from "vite";

import type { OldestEngines } from "#shared/engines/oldest-engines.ts";
import { targetsFor } from "#shared/engines/targets.ts";

/**
 * What the pages are built with where their own Vite config says nothing: a plugin sets it, since an option given to
 * `vite.build` itself would win over that config.
 */
export function pageDefaults(engines: OldestEngines) {
  const targets = targetsFor(engines);
  return {
    name: "vscode-svelte:page-defaults",
    config({ build = {}, worker = {} }) {
      // Vite takes the scripts' target for the stylesheets too, so a project's own one counts for both
      const isStyleTargeted = build.target !== undefined || build.cssTarget !== undefined;
      return {
        build: {
          ...(build.target === undefined ? { target: targets.page } : {}),
          ...(isStyleTargeted ? {} : { cssTarget: targets.css }),
          // The minifier (Lightning CSS 1.33) drops, reorders and refuses valid CSS, to save bytes read from the disk
          cssMinify: build.cssMinify ?? false,
          // The page's policy lets nothing fetch a `data:` URL or start a worker from one
          assetsInlineLimit: build.assetsInlineLimit ?? 0
        },
        // Top-level `await` and `import.meta` need a module, which every webview engine starts a worker from
        worker: {
          format: worker.format ?? "es"
        }
      };
    }
  } satisfies Plugin;
}
