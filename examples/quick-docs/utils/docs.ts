import { type SymbolDoc, SymbolKind } from "vscode-svelte/entrypoints";

/** The type a prop is declared with, by prop name: what a user component would write in its own `$props()`. */
export const PROP_TYPES: ReadonlyMap<string, string> = new Map([["glyph", "GlyphInput"]]);

/** The docs of what the library adds. Each is the hover and the documentation of the completion row. */
export const SYMBOLS: readonly SymbolDoc[] = [
  {
    kind: SymbolKind.MARKUP_TAG,
    name: "Card",
    description: "A bordered surface that groups related content.",
    url: "https://example.com/ui/card",
    label: "Card reference"
  },
  {
    kind: SymbolKind.MARKUP_ATTRIBUTE,
    name: "variant",
    parent: "Card",
    description: "How the card is drawn.",
    values: [
      {
        name: "outlined",
        description: "A border and no fill."
      },
      {
        name: "filled",
        description: "A fill and no border.",
        url: "https://example.com/ui/card#filled"
      }
    ]
  },
  {
    kind: SymbolKind.CSS_CUSTOM_PROPERTY,
    name: "--card-gap",
    description: "The space between the card's children.",
    syntax: "<length>"
  }
];

/** The docs of a type, for a prop of that type that nothing above documents. */
export const TYPE_DOCS: ReadonlyMap<string, SymbolDoc> = new Map([
  [
    "GlyphInput",
    {
      kind: SymbolKind.MARKUP_ATTRIBUTE,
      name: "GlyphInput",
      description: "A glyph name or a character from the icon font."
    }
  ]
]);
