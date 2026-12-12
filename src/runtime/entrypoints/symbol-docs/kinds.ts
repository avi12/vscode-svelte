// The kinds of symbol the locator tells apart. The runtime keeps its own copy of the public names, as it cannot import
// a value from outside itself; `symbol-docs-parity.test.ts` holds the two equal
import type { SymbolKind as PublicSymbolKind } from "#entrypoint/registrations/symbol-docs.ts";

export const SymbolKind = {
  CSS_PROPERTY: "css-property",
  CSS_VALUE: "css-value",
  CSS_CUSTOM_PROPERTY: "css-custom-property",
  MARKUP_TAG: "markup-tag",
  MARKUP_ATTRIBUTE: "markup-attribute",
  MARKUP_ATTRIBUTE_VALUE: "markup-attribute-value",
  MARKUP_DIRECTIVE: "markup-directive",
  MARKUP_SNIPPET: "markup-snippet",
  SCRIPT_IDENTIFIER: "script-identifier",
  SCRIPT_MEMBER: "script-member",
  SCRIPT_PROPERTY: "script-property",
  SCRIPT_STRING: "script-string"
} as const satisfies Record<string, PublicSymbolKind>;

/** One of the kinds of symbol. */
export type SymbolKind = (typeof SymbolKind)[keyof typeof SymbolKind];
