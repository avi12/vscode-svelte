// Which module the specifier of a host module's import names

import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ImportType, withoutQuery } from "./typed-imports.ts";
import type { ImportAttributes } from "./typed-imports.ts";

const RELATIVE = /^\.\.?\//u;
/** Of a CommonJS file, whose members are exports besides the default one, `module.exports`. */
export const COMMON_JS_EXTENSION = ".cjs";
/** What only Node itself loads, so a computed specifier of one goes to it as it is. */
const NATIVE_EXTENSIONS = new Set([".node", ".wasm"]);

/** The id by which the server knows a file, its query kept. */
function idOfUrl(url: string) {
  return fileURLToPath(url).replaceAll("\\", "/") + new URL(url).search;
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
