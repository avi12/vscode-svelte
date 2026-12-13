// The documentation of CSS keywords from intellij-svelte's data, as the docs `defineSymbolDocs` takes: each property
// with its page, each value with its sentence and link. The built-in CSS service's own text stays first in a popup;
// these add what it lacks and the links
import { SymbolKind } from "#entrypoint/registrations/symbol-docs.ts";

import { CSS_KEYWORDS } from "./keywords.generated.ts";

const MDN_PAGE = "https://developer.mozilla.org/docs/Web/CSS/";
const LABEL = "MDN Reference";

interface KeywordProperty {
  url: string;
  values: Readonly<Record<string, string>>;
  anchors?: Readonly<Record<string, string>>;
}

/** The MDN page of a value: its own anchor on the page that explains it, else the property's page. */
function valueUrl({ property, value }: { property: KeywordProperty; value: string }) {
  const page = property.anchors?.[value];
  return page === undefined ? property.url : `${MDN_PAGE}${page}#${value}`;
}

/**
 * The docs of every CSS property the data lists, with its values.
 *
 * @example
 *   defineSymbolDocs({ selector: ["css", "svelte"], symbols: cssKeywordDocs() });
 * @returns One doc per property; none carries a sentence of its own for the property.
 */
export function cssKeywordDocs() {
  const properties: Readonly<Record<string, KeywordProperty>> = CSS_KEYWORDS.properties;
  return Object.entries(properties).map(([name, property]) => ({
    kind: SymbolKind.CSS_PROPERTY,
    name,
    description: "",
    url: property.url,
    label: LABEL,
    values: Object.entries(property.values).map(([value, description]) => ({
      name: value,
      description,
      url: valueUrl({
        property,
        value
      }),
      label: LABEL
    }))
  }));
}
