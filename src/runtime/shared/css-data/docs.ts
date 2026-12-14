import { SymbolKind } from "#runtime/entrypoints/symbol-docs/locate.generated.ts";
// The documentation of CSS keywords from intellij-svelte's data, as the docs `defineSymbolDocs` takes: each property
// with its page, each value with its sentence and link, the words every property takes and the named colours with a
// swatch. The built-in CSS service's own text stays first in a popup; these add what it lacks and the links
import { svgDataUri } from "#runtime/shared/svg-data-uri.ts";

import { CSS_KEYWORDS } from "./keywords.generated.ts";

const MDN_PAGE = "https://developer.mozilla.org/docs/Web/CSS/";
const LABEL = "MDN Reference";
const SWATCH_SIZE = 16;

interface KeywordProperty {
  url: string;
  values: Readonly<Record<string, string>>;
  anchors?: Readonly<Record<string, string>>;
}

interface Named {
  url: string;
  hex: Readonly<Record<string, string>>;
}

interface Described {
  description: string;
  url: string;
}

/** The MDN page of a value: its own anchor on the page that explains it, else the property's page. */
function valueUrl({ property, value }: { property: KeywordProperty; value: string }) {
  const page = property.anchors?.[value];
  return page === undefined ? property.url : `${MDN_PAGE}${page}#${value}`;
}

function swatchOf(hex: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SWATCH_SIZE}" height="${SWATCH_SIZE}"><rect width="${SWATCH_SIZE}" height="${SWATCH_SIZE}" fill="${hex}" stroke="#8a8a8a"/></svg>`;
  return svgDataUri(svg);
}

function propertyDocs() {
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

function wordDoc({ name, found }: { name: string; found: Described }) {
  return {
    kind: SymbolKind.CSS_VALUE,
    name,
    description: found.description,
    url: found.url,
    label: LABEL
  };
}

/** The words every property takes, and the system colours and `transparent`: one doc each, whichever property. */
function wordDocs() {
  const globals: Readonly<Record<string, Described>> = CSS_KEYWORDS.globals;
  const extras: Readonly<Record<string, Described>> = CSS_KEYWORDS.colors.extras;
  return [...Object.entries(globals), ...Object.entries(extras)].map(([name, found]) =>
    wordDoc({
      name,
      found
    })
  );
}

function colorDocs() {
  const colors: Named = CSS_KEYWORDS.colors;
  const { url, hex } = colors;
  return Object.entries(hex).map(([name, value]) => ({
    kind: SymbolKind.CSS_VALUE,
    name,
    description: `![${name}](${swatchOf(value)}) \`${value}\``,
    url,
    label: LABEL
  }));
}

/**
 * The docs of every CSS property the data lists with its values, of the words every property takes, and of the named
 * colours with their hex and a swatch.
 *
 * @example
 *   defineSymbolDocs({ selector: ["css", "svelte"], symbols: cssKeywordDocs() });
 * @returns The docs; no property carries a sentence of its own, the built-in service has it.
 */
export function cssKeywordDocs() {
  return [...propertyDocs(), ...wordDocs(), ...colorDocs()];
}
