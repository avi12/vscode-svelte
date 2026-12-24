// `Symbol.dispose`, `Symbol.asyncDispose` and what the iterators have under them (ES2027)
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";

/** Adds one of the language's own symbols, which nothing can replace. */
function defineSymbol(name: string) {
  const isNative = Object.hasOwn(Symbol, name);
  if (!isNative) {
    Object.defineProperty(Symbol, name, { value: Symbol(`Symbol.${name}`) });
  }
}

/** The object that every iterator of an async generator has its methods from. */
function asyncIteratorPrototype() {
  async function* none() {}

  const generator: object = Object.getPrototypeOf(none.prototype);
  const prototype: object = Object.getPrototypeOf(generator);
  return prototype;
}

/** Adds them where the engine lacks them. */
export function install() {
  defineSymbol("dispose");
  defineSymbol("asyncDispose");
  define({
    target: Iterator.prototype,
    members: {
      [Symbol.dispose](this: Iterator<unknown>) {
        const close = this.return ?? undefined;
        if (close !== undefined) {
          apply(close, this, []);
        }
      }
    }
  });
  define({
    target: asyncIteratorPrototype(),
    members: {
      async [Symbol.asyncDispose](this: AsyncIterator<unknown>) {
        const close = this.return ?? undefined;
        if (close !== undefined) {
          await apply(close, this, []);
        }
      }
    }
  });
}
