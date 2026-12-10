// The `@/` alias of the extension folder, one definition for the host modules and the pages, in development and builds

import path from "node:path";

/**
 * Vite's `resolve.alias` entries that make `@/` the extension folder, or none for an extension that maps `@/` itself.
 */
export function rootAliases({ root, isEnabled }: { root: string; isEnabled: boolean }) {
  return isEnabled
    ? [
        {
          find: /^@(?=\/)/,
          replacement: path.resolve(root).replaceAll("\\", "/")
        }
      ]
    : [];
}
