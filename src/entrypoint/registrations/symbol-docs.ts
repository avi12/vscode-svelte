// The entrypoint that documents the symbols an extension adds: one table per symbol, shown by the hover and by the
// documentation of the completion row alike, in every language of the files the selector matches
import type { DocumentSelector, ExtensionContext, TextDocument } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/**
 * What a stretch of text in a document is, for the documentation of it: the language it is written in and the kind
 * of symbol. The same names as `intellij-svelte`'s `SymbolKind`.
 */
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
} as const;

/** One of the kinds of symbol a place in a document can be. */
export type SymbolKind = (typeof SymbolKind)[keyof typeof SymbolKind];

/** The symbol under an offset: what it is, its name, what it belongs to, and its range as offsets in the text. */
export interface SymbolContext {
  kind: SymbolKind;
  name: string;
  /** The symbol this one belongs to: a property for its value, an attribute for its value, the object of a member. */
  parent?: string;
  /** The symbol the parent belongs to: the tag of an attribute whose value this is. */
  owner?: string;
  start: number;
  end: number;
  /** The document the symbol is in, when the documentation is asked for at a place in it (a hover). */
  source?: SymbolSource;
}

/** The text of a document and where it lives, for a resolver that has to read what surrounds a symbol. */
export interface SymbolSource {
  text: string;
  path?: string | undefined;
}

/** What is asked of the documentation: a kind and a name, with what the symbol belongs to when known. */
export interface SymbolQuery {
  kind: SymbolKind;
  name: string;
  parent?: string | undefined;
  owner?: string | undefined;
  source?: SymbolSource | undefined;
}

/** One value a symbol takes, with what it means and, for a name that stands for something larger, what it expands to. */
export interface SymbolValueDoc {
  name: string;
  description?: string | undefined;
  /** What the value stands for, such as the setters of a style key. */
  expands?: string | undefined;
  /** A link to the value's own reference, shown in the value's popup. */
  url?: string | undefined;
  /** The text of that link; "Documentation" when absent. */
  label?: string | undefined;
}

/** The documentation of one symbol: written once, and shown by the hover and the completion row alike. */
export interface SymbolDoc {
  kind: SymbolKind;
  name: string;
  /** The symbol it belongs to: the property of a value, the attribute of a value, the object of a member, the tag of an attribute. */
  parent?: string | undefined;
  /** The attribute's tag, for a value of an attribute. */
  owner?: string | undefined;
  title?: string | undefined;
  /** The grammar of what it accepts, such as `theme | composition`. */
  syntax?: string | undefined;
  description: string;
  values?: readonly SymbolValueDoc[] | undefined;
  expands?: string | undefined;
  example?: string | undefined;
  /** A link to the full reference, drawn as the last row of the popup. */
  url?: string | undefined;
  /** The text of that link, such as "MDN Reference"; "Documentation" when absent. */
  label?: string | undefined;
}

/** Documentation for a symbol too many to list, such as every resource key: asked for the one under the pointer. */
export type SymbolDocResolver = (context: SymbolContext) => SymbolDoc | undefined;

/**
 * The declared type of the prop an attribute sets: for `glyph` of `<CardFrame glyph={...}>`, the type written for it in
 * the component's own `Props`, such as `GlyphInput`. Read from `context.source`; `undefined` when it is not known.
 */
export type SymbolPropType = (context: SymbolContext) => string | undefined;

/** Documentation of a type by its name, such as `GlyphInput`, tried for a prop of that declared type. */
export type SymbolTypeResolver = (where: { typeName: string; context: SymbolContext }) => SymbolDoc | undefined;

/** What `onDocs` is given: the documentation, to answer from the extension's own code. */
export interface SymbolDocsController {
  /** The documentation of the text at an offset; `null` where there is none. */
  hover(where: { text: string; path?: string | undefined; offset: number }): {
    start: number;
    end: number;
    markdown: string;
  } | null;
  /** The popup markdown of a symbol by kind and name; undefined when none is written. */
  markdownFor(query: SymbolQuery): string | undefined;
  /** The documentation written for a symbol, from the listed ones first and then the resolvers. */
  find(query: SymbolQuery): SymbolDoc | undefined;
  /** Every listed symbol of a kind, optionally of one parent, in the order written. */
  list(where: { kind: SymbolKind; parent?: string }): SymbolDoc[];
  /** What the text at an offset is, in a component, a stylesheet or a script; `null` where nothing is documentable. */
  symbolAt(where: { text: string; path?: string | undefined; offset: number }): SymbolContext | null;
}

/** The symbols to document, and where. */
export interface SymbolDocsRegistration {
  /** The documents to document symbols in, such as `["svelte", "css", "scss", "less", "typescript", "javascript"]`. */
  selector: DocumentSelector;
  /** The symbols that are listed, by kind and name. */
  symbols?: readonly SymbolDoc[];
  /** Resolvers for the symbols that are computed from a table, tried when no listed symbol matches. */
  resolvers?: readonly SymbolDocResolver[];
  /**
   * Finds what type a component's prop is declared as, for the props that no listed symbol or resolver documents: an
   * attribute whose component is the user's own and whose `Props` carry no description. Answered with `typeResolvers`.
   */
  propType?: SymbolPropType;
  /** Documentation of a declared type name, asked with the answer of `propType`. */
  typeResolvers?: readonly SymbolTypeResolver[];
  /**
   * Whether the symbols are documented in a document the selector matched, such as a project that uses the library;
   * every matched document when not given. Asked on each hover and completion.
   */
  when?(document: TextDocument): boolean | Promise<boolean>;
  /**
   * The kinds of listed symbol to offer as completion rows, with their documentation. Only for what the built-in
   * provider of the language does not list: rows that a language server lists are enriched instead, never repeated.
   */
  complete?: readonly SymbolKind[];
  /**
   * Whether the rows the Svelte language server lists get the documentation of the symbols written here; on when not
   * given. They are enriched through its client's middleware, so no second row appears.
   */
  enrichSvelte?: boolean;
  /**
   * Whether the documentation of CSS keywords from `vscode-svelte/css-data` (every property's page and values, the words
   * every property takes, the named colours with a swatch) is part of the symbols, when the selector reaches CSS, SCSS,
   * Less or Svelte; on when not given. Symbols listed here win over it of the same name.
   */
  cssKeywords?: boolean;
  /**
   * Whether the documentation of HTML attributes and their values from intellij-svelte's data is part of the symbols,
   * when the selector reaches HTML or Svelte; on when not given. Symbols listed here win over it of the same name.
   */
  htmlAttributes?: boolean;
  /** Gets the documentation, for commands and the extension's own providers. */
  onDocs?(docs: SymbolDocsController, context: ExtensionContext): void;
}

/**
 * An entrypoint that documents the symbols an extension adds, in every language of a file: tags, props, directives,
 * CSS properties and values, script members and strings. One entry answers the hover and the completion row.
 *
 * @example
 * export default defineSymbolDocs({
 *   selector: ["svelte", "css"],
 *   symbols: [{ kind: SymbolKind.CSS_PROPERTY, name: "-x-y", description: "Does y.", url: "https://x.dev/y" }]
 * });
 */
export function defineSymbolDocs(registration: SymbolDocsRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.SYMBOL_DOCS
  } as const;
}
