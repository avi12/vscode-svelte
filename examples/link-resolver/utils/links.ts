import type { DocLink } from "vscode-svelte/doc-links";

/** The pages of this example's own platform, by property: shown after the web page. */
export const VENDOR_PAGES: ReadonlyMap<string, DocLink> = new Map([
  [
    "--brush-size",
    {
      url: "https://example.com/brush#size",
      label: "Brush size"
    }
  ]
]);
