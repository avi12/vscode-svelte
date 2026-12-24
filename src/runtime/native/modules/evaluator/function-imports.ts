// The specifiers a module of the function format imports. Its `import` statements are `await __vite_ssr_import__("x")`
// calls by then, which a lexer of ECMAScript imports does not see, and the graph needs them to fetch what a module
// needs and to know who imports whom

import { isSupported, sourceIdOf } from "./import-request.ts";
import type { ImportAttributes } from "./import-request.ts";

/** A string as the server writes it, with `JSON.stringify`. */
const TEXT = String.raw`"(?:[^"\\\n]|\\.)*"`;
/** What the server says of an import besides its specifier: JSON, whose `attributes` are an object of their own. */
const META = String.raw`\{(?:${TEXT}|[^"{}]|\{(?:${TEXT}|[^"{}])*\})*\}`;
const STATIC = new RegExp(String.raw`__vite_ssr_import__\((?<specifier>${TEXT})(?:, (?<meta>${META}))?\)`, "gu");
const DYNAMIC = new RegExp(String.raw`__vite_ssr_dynamic_import__\((?<specifier>${TEXT})\)`, "gu");

/** The attributes of an import, of which the server writes only those that are strings. */
function attributesOf(meta: string | undefined) {
  const attributes: ImportAttributes = meta === undefined ? {} : Object(Object(JSON.parse(meta)).attributes);
  return attributes;
}

/**
 * The specifiers a function-format module imports, statically or through a literal `import()`.
 *
 * @example
 * functionImportsOf({ code: 'const a = await __vite_ssr_import__("/p/a.ts", {});', isDynamic: false }); // ["/p/a.ts"]
 */
export function functionImportsOf({ code, isDynamic }: { code: string; isDynamic: boolean }) {
  return [...code.matchAll(isDynamic ? DYNAMIC : STATIC)].flatMap(({ groups }) => {
    const specifier: unknown = JSON.parse(groups?.["specifier"] ?? "null");
    const attributes = attributesOf(groups?.["meta"]);
    // An import that asks for what no host module gets fails as it runs, and needs nothing fetched for that
    const isModule = typeof specifier === "string" && isSupported(attributes);
    return isModule
      ? [
          sourceIdOf({
            id: specifier,
            attributes
          })
        ]
      : [];
  });
}
