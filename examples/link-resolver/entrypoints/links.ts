import { Hover, MarkdownString } from "vscode";
import { resolveDocLinks } from "vscode-svelte/doc-links";
import { defineHoverProvider } from "vscode-svelte/entrypoints";

import { VENDOR_PAGES } from "@/utils/links.ts";

const PROPERTY_NAME = /--?[a-z][a-z-]*/u;

// The links under a CSS property's name: the verified MDN page first, then the plugin's own page
export default defineHoverProvider({
  selector: "css",
  createProvider: () => ({
    provideHover(document, position) {
      const range = document.getWordRangeAtPosition(position, PROPERTY_NAME);
      if (range === undefined) {
        return undefined;
      }

      const name = document.getText(range);
      const vendor = VENDOR_PAGES.get(name);
      const links = resolveDocLinks({
        subject: {
          domain: "css",
          name
        },
        vendors: vendor ? [vendor] : []
      });
      const markdown = links.map(({ url, label }) => `[${label}](${url})`).join(" | ");
      return markdown ? new Hover(new MarkdownString(markdown), range) : undefined;
    }
  })
});
