// The documentation of HTML attributes from intellij-svelte's data, as the docs `defineSymbolDocs` takes: each
// attribute with its sentence and link, each value with its own. The built-in HTML service's text stays first in a popup;
// these add what it lacks and the links
import { SymbolKind } from "#runtime/entrypoints/symbol-docs/locate.generated.ts";

import { HTML_ATTRIBUTES } from "./attributes.generated.ts";

const GLOBAL_TAG = "*";
const LABEL = "Reference";
/** A shorter text, such as "(HTML5)", is a tag and not a sentence. */
const MIN_SENTENCE = 8;

interface RowValue {
  description: string;
  url?: string;
}

interface Row {
  description: string;
  url: string;
  values?: Readonly<Record<string, RowValue>>;
}

/**
 * The docs of every HTML attribute the data lists, global ones without an owner and the others by tag, each with its
 * values.
 *
 * @example
 *   defineSymbolDocs({ selector: ["html", "svelte"], symbols: htmlAttributeDocs() });
 * @returns One doc per attribute and tag.
 */
export function htmlAttributeDocs() {
  const rows: Readonly<Record<string, Row>> = HTML_ATTRIBUTES.attributes;
  return Object.entries(rows).map(([key, row]) => {
    const [tag = GLOBAL_TAG, name = ""] = key.split(":");
    return {
      kind: SymbolKind.MARKUP_ATTRIBUTE,
      name,
      ...(tag === GLOBAL_TAG ? {} : { parent: tag }),
      description: row.description,
      url: row.url,
      label: LABEL,
      values: Object.entries(row.values ?? {})
        .filter(([, found]) => found.description.length >= MIN_SENTENCE)
        .map(([value, found]) => ({
          name: value,
          description: found.description,
          url: found.url ?? row.url,
          label: LABEL
        }))
    };
  });
}
