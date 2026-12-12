// The specifiers a module of the function format imports. Its `import` statements are `await __vite_ssr_import__("x")`
// calls by then, which a lexer of ECMAScript imports does not see, and the graph needs them to fetch what a module
// needs and to know who imports whom

/** A string literal of a specifier, as the server writes it with `JSON.stringify`. */
const LITERAL = String.raw`("(?:[^"\\\n]|\\.)*")`;
const STATIC = new RegExp(String.raw`__vite_ssr_import__\(${LITERAL}`, "gu");
const DYNAMIC = new RegExp(String.raw`__vite_ssr_dynamic_import__\(${LITERAL}\)`, "gu");

function literalsOf({ code, pattern }: { code: string; pattern: RegExp }) {
  return [...code.matchAll(pattern)].flatMap(([, literal]) => {
    if (literal === undefined) {
      return [];
    }

    const specifier: unknown = JSON.parse(literal);
    return typeof specifier === "string" ? [specifier] : [];
  });
}

/**
 * The specifiers a function-format module imports, statically or through a literal `import()`.
 *
 * @example
 * functionImportsOf({ code: 'const a = await __vite_ssr_import__("/p/a.ts", {});', isDynamic: false }); // ["/p/a.ts"]
 */
export function functionImportsOf({ code, isDynamic }: { code: string; isDynamic: boolean }) {
  return literalsOf({
    code,
    pattern: isDynamic ? DYNAMIC : STATIC
  });
}
