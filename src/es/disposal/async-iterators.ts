// `AsyncIterator.prototype[Symbol.asyncDispose]` (ES2027), by which `await using` closes an asynchronous iterator
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";

/** The object that every iterator of an async generator has its methods from. */
function asyncIteratorPrototype() {
  async function* none() {}

  const generator: object = Object.getPrototypeOf(none.prototype);
  const prototype: object = Object.getPrototypeOf(generator);
  return prototype;
}

/** Adds it where the engine lacks it. The symbol must be there. */
export function install() {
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
