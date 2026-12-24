// What an import of a host module asks for: the module its specifier names, and what `with { type }` makes of the file

import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** What the `type` attribute of an import may ask for. A stylesheet (`css`) is a page's: an extension host has none. */
export const ImportType = {
  /** The value a file holds, whatever its extension. */
  JSON: "json",
  /** The text of a file. */
  TEXT: "text"
} as const;

/** The attributes of an import, by name. */
export type ImportAttributes = Readonly<Record<string, unknown>>;

const JSON_EXTENSION = ".json";
/** The query by which the server answers any file as its text. */
const TEXT_QUERY = "text";
const RELATIVE = /^\.\.?\//u;
/** What only Node itself loads, so a computed specifier of one goes to it as it is. */
const NATIVE_EXTENSIONS = new Set([".cjs", ".node", ".wasm"]);

function withoutQuery(id: string) {
  return id.split("?", 1)[0] ?? id;
}

function textIdOf(id: string) {
  return id.includes("?") ? `${id}&${TEXT_QUERY}` : `${id}?${TEXT_QUERY}`;
}

/** The id by which the server knows a file, its query kept. */
function idOfUrl(url: string) {
  return fileURLToPath(url).replaceAll("\\", "/") + new URL(url).search;
}

/** The first attribute that no import of a host module takes. */
function unsupportedOf(attributes: ImportAttributes) {
  const types = new Set<unknown>(Object.values(ImportType));
  return Object.entries(attributes).find(([key, value]) => key !== "type" || !types.has(value));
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
    const types = Object.values(ImportType).map(type => `"${type}"`);
    throw new TypeError(
      `${importer} imports ${specifier} with ${key} "${String(value)}"; a host module's import takes type ${types.join(" or ")}`
    );
  }
}

/** Whether a module is JSON by its name, whose value the server's module of it holds. */
export function isJsonFile(id: string) {
  return path.extname(withoutQuery(id)) === JSON_EXTENSION;
}

/** The id of the module that holds what an import of `id` with `attributes` needs. */
export function sourceIdOf({ id, attributes }: { id: string; attributes: ImportAttributes }) {
  const type = attributes["type"];
  const isText = type === ImportType.TEXT || (type === ImportType.JSON && !isJsonFile(id));
  return isText ? textIdOf(id) : id;
}

/** Finds a package's file, as an import of it by the module at the URL `parent` does; its URL. */
export type ResolvePackage = (parts: { specifier: string; parent: string }) => string;

/** Finds it as `require` does: what there is where no hooks of a graph are, which know how to ask Node. */
export function requiredUrl({ specifier, parent }: Parameters<ResolvePackage>[0]) {
  return pathToFileURL(createRequire(parent).resolve(specifier)).href;
}

/**
 * `import.meta.resolve` of a module, whose URL is `parent`.
 *
 * @example
 * resolveUrl({ specifier: "./a.txt", parent: "file:///C:/p/lib/b.ts", resolvePackage }); // "file:///C:/p/lib/a.txt"
 */
export function resolveUrl({
  specifier,
  parent,
  resolvePackage
}: {
  specifier: string;
  parent: string;
  resolvePackage: ResolvePackage;
}) {
  if (isBuiltin(specifier)) {
    return specifier.startsWith("node:") ? specifier : `node:${specifier}`;
  }

  const isPath = RELATIVE.test(specifier) || specifier.startsWith("/");
  if (isPath) {
    return new URL(specifier, parent).href;
  }

  if (URL.canParse(specifier)) {
    return new URL(specifier).href;
  }

  return resolvePackage({
    specifier,
    parent
  });
}

/**
 * The specifier of an `import()` as the server would have written it. The server resolves a literal one; one computed as
 * the module runs comes as the module made it.
 */
export function computedSpecifier({
  specifier,
  attributes,
  parent,
  resolvePackage
}: {
  specifier: string;
  attributes: ImportAttributes;
  parent: string;
  resolvePackage: ResolvePackage;
}) {
  if (path.isAbsolute(specifier)) {
    return specifier;
  }

  // Node does not import text, so whatever is asked as text is the server's to answer
  if (attributes["type"] === ImportType.TEXT) {
    return idOfUrl(
      resolveUrl({
        specifier,
        parent,
        resolvePackage
      })
    );
  }

  const isServed = RELATIVE.test(specifier) && !NATIVE_EXTENSIONS.has(path.extname(withoutQuery(specifier)));
  return isServed ? idOfUrl(new URL(specifier, parent).href) : specifier;
}
