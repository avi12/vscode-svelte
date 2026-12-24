// Imports by attribute in either extension host under `dev`: what `with { type }` may ask for, and what it makes of a
// file. No Node module is named here, since the web worker's runner loads this too

import { createNamespace } from "./namespace.ts";
import type { Namespace } from "./namespace.ts";

/** What the `type` attribute of an import may ask for. A stylesheet (`css`) is a page's: an extension host has none. */
export const ImportType = {
  /** The text of a file. */
  TEXT: "text",
  /** The value a file holds, whatever its extension. */
  JSON: "json"
} as const;

/** The attributes of an import, by name. */
export type ImportAttributes = Readonly<Record<string, unknown>>;

const TYPE = "type";
/** What a page alone can import: a `CSSStyleSheet`. */
const SHEET_TYPE = "css";
/** The query by which the server answers any file as its text. */
const TEXT_QUERY = "text";
const JSON_FILE = /[^\\/]\.json$/u;

/** A module's id without what the import asks of the file. */
export function withoutQuery(id: string) {
  return id.split("?", 1)[0] ?? id;
}

function textIdOf(id: string) {
  return id.includes("?") ? `${id}&${TEXT_QUERY}` : `${id}?${TEXT_QUERY}`;
}

/** The first attribute that no import of a host module takes. */
function unsupportedOf(attributes: ImportAttributes) {
  const types = new Set<unknown>(Object.values(ImportType));
  return Object.entries(attributes).find(([key, value]) => key !== TYPE || !types.has(value));
}

/** What is wrong with an attribute, in the words of a build (`shared/vite/import-attributes.ts`). */
function refusalOf([key, value]: [key: string, value: unknown]) {
  if (key !== TYPE) {
    return "which no import takes: leave the attribute out";
  }

  if (value === SHEET_TYPE) {
    return 'which gives a CSSStyleSheet: only a page has one. Import it from a page, or as text, with { type: "text" }';
  }

  const types = Object.values(ImportType).map(type => JSON.stringify(type));
  return `which is no type of import: use ${types.join(" or ")}, or leave the attribute out`;
}

/** Whether a host module's import may have these attributes. */
export function isSupported(attributes: ImportAttributes) {
  return unsupportedOf(attributes) === undefined;
}

/**
 * Stops an import whose attributes a host module's import cannot have.
 * @throws {TypeError} The message names the importer.
 */
export function assertSupported({
  attributes,
  specifier,
  importer
}: {
  attributes: ImportAttributes;
  specifier: string;
  importer: string;
}) {
  const unsupported = unsupportedOf(attributes);
  if (unsupported) {
    const [key, value] = unsupported;
    const written = `{ ${key}: ${JSON.stringify(String(value))} }`;
    throw new TypeError(`${importer} imports "${specifier}" with ${written}, ${refusalOf(unsupported)}`);
  }
}

/** Whether a module is JSON by its name, whose value the server's module of it holds. */
function isJsonFile(id: string) {
  return JSON_FILE.test(withoutQuery(id));
}

/** The id of the module that holds what an import of `id` with `attributes` needs. */
export function sourceIdOf({ id, attributes }: { id: string; attributes: ImportAttributes }) {
  const type = attributes[TYPE];
  const isText = type === ImportType.TEXT || (type === ImportType.JSON && !isJsonFile(id));
  return isText ? textIdOf(id) : id;
}

/** The value of a JSON file; what is wrong with its text is told with its name. */
export function parsedJson({ id, text }: { id: string; text: string }) {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch (error) {
    throw new SyntaxError(`${id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** What an importer that asks for JSON gets: the value, as the default export alone. */
function jsonExporter({ id, exports }: { id: string; exports: Namespace }) {
  const namespace = createNamespace();
  if (isJsonFile(id)) {
    namespace.define({
      name: "default",
      get: () => exports["default"]
    });
  } else {
    const value = parsedJson({
      id,
      text: String(exports["default"])
    });
    namespace.define({
      name: "default",
      get: () => value
    });
  }

  namespace.complete();
  return namespace;
}

/** Makes what importers that ask for JSON get, one for the exports of each module that it is read from. */
export function createJsonExporters() {
  const known: WeakMap<Namespace, ReturnType<typeof jsonExporter>> = new WeakMap();
  /** The value of the file `id`, from the `exports` of the module that {@link sourceIdOf} names. */
  return ({ id, exports }: { id: string; exports: Namespace }) => {
    const exporter =
      known.get(exports) ??
      jsonExporter({
        id,
        exports
      });
    known.set(exports, exporter);
    return exporter;
  };
}
