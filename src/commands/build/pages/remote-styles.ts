import type { Plugin } from "vite";

import { fileOfModule, STYLESHEET } from "./stylesheet.ts";

const COMMENT = /\/\*[^]*?\*\//gu;
const REMOTE_IMPORT =
  /@import\s*(?:url\(\s*)?(?:(?<quote>["'])(?<quoted>(?:https?:)?\/\/.+?)\k<quote>|(?<bare>(?:https?:)?\/\/[^)\s;]+))/giu;

/** Warns of an `@import` of a remote stylesheet: the page's policy takes stylesheets of the extension alone. */
export function remoteStyles() {
  return {
    name: "vscode-svelte:remote-styles",
    transform: {
      filter: {
        id: STYLESHEET,
        code: /@import/iu
      },
      handler(code, id) {
        for (const { groups } of code.replace(COMMENT, "").matchAll(REMOTE_IMPORT)) {
          const url = groups?.["quoted"] ?? groups?.["bare"];
          this.warn(
            `${fileOfModule(id)} imports ${url}, which a webview never loads: its policy takes stylesheets ` +
              "of the extension alone. Ship the file with the extension instead"
          );
        }
      }
    }
  } satisfies Plugin;
}
