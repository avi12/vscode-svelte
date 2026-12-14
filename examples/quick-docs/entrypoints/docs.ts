import { defineSymbolDocs, SymbolKind } from "vscode-svelte/entrypoints";

import { PROP_TYPES, SYMBOLS, TYPE_DOCS } from "@/utils/docs.ts";

export default defineSymbolDocs({
  languages: ["svelte", "css"],
  symbols: SYMBOLS,
  // A prop no symbol above documents is looked up by its declared type
  propType: ({ name }) => PROP_TYPES.get(name),
  typeResolvers: [({ typeName }) => TYPE_DOCS.get(typeName)],
  // The Svelte server's own rows get these docs added to theirs, and no second row is made
  enrichSvelte: true,
  // The CSS keywords of vscode-svelte/css-data (every property's values, `inherit`, the named colours with a swatch)
  // are documented too, as the selector reaches CSS; `cssKeywords: false` turns that off
  cssKeywords: true,
  complete: [SymbolKind.CSS_CUSTOM_PROPERTY]
});
