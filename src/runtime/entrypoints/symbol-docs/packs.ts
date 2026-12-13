// The packs of documentation the framework brings: each is a list of docs, the languages it applies to and the option of
// `defineSymbolDocs` and of the plugin config that turns it off. One data table, so a registration, the implicit one of a
// built extension and the config all read the same list and no pack has a branch of its own
import type { SymbolDoc } from "#entrypoint/registrations/symbol-docs.ts";
import { cssKeywordDocs } from "#runtime/shared/css-data/docs.ts";
import { htmlAttributeDocs } from "#runtime/shared/html-data/docs.ts";

/** The option, on a registration and in `vscode-svelte.config.ts`, of each pack. */
export const PackOption = {
  CSS_KEYWORDS: "cssKeywords",
  HTML_ATTRIBUTES: "htmlAttributes"
} as const;
type PackOptionName = (typeof PackOption)[keyof typeof PackOption];

/** One pack of documentation. */
export interface DocsPack {
  option: PackOptionName;
  languages: readonly string[];
  docs(): SymbolDoc[];
}

export const DOCS_PACKS: readonly DocsPack[] = [
  {
    option: PackOption.CSS_KEYWORDS,
    languages: ["css", "scss", "less", "svelte"],
    docs: cssKeywordDocs
  },
  {
    option: PackOption.HTML_ATTRIBUTES,
    languages: ["html", "svelte"],
    docs: htmlAttributeDocs
  }
];

function isLanguageFilter(value: unknown): value is { language: string } {
  return typeof value === "object" && value !== null && "language" in value && typeof value.language === "string";
}

function languagesOf(selector: unknown) {
  const items: unknown[] = [selector].flat(Number.POSITIVE_INFINITY);
  return items.flatMap(item => {
    if (typeof item === "string") {
      return [item];
    }

    return isLanguageFilter(item) ? [item.language] : [];
  });
}

/** The options a registration may carry to turn a pack off; on when not given. */
export type PackOptions = Partial<Record<PackOptionName, boolean | undefined>>;

/** The packs a registration brings: not turned off, and applying to a language its selector reaches. */
export function packsOf({ selector, options }: { selector: unknown; options: PackOptions }) {
  const reached = new Set(languagesOf(selector));
  return DOCS_PACKS.filter(
    pack => options[pack.option] !== false && pack.languages.some(language => reached.has(language))
  );
}
