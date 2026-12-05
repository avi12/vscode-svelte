import path from "node:path";

import { rootAliases } from "#runtime/host/root-alias.cjs";
import type { ConfiguredExtension } from "#shared/config.ts";
import { PUBLIC_FOLDER } from "#shared/protocol.ts";

/** What the pages' Vite, which only builds them, is set to. */
export function pagesViteOptions({ root, config }: ConfiguredExtension) {
  return {
    // Served at the development server's root, and copied as it is beside the built pages
    publicDir: path.join(root, PUBLIC_FOLDER),
    resolve: {
      // A linked package's components must run on the page's one Svelte, not on a second copy beside them
      dedupe: ["svelte"],
      alias: rootAliases({
        root,
        isEnabled: config.rootAlias
      })
    }
  };
}
