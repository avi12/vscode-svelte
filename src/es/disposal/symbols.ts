// `Symbol.dispose` and `Symbol.asyncDispose` (ES2027)

/** Adds one of the language's own symbols, which nothing can replace. */
function defineSymbol(name: string) {
  const isNative = Object.hasOwn(Symbol, name);
  if (!isNative) {
    Object.defineProperty(Symbol, name, { value: Symbol(`Symbol.${name}`) });
  }
}

/** Adds them where the engine lacks them. */
export function install() {
  defineSymbol("dispose");
  defineSymbol("asyncDispose");
}
