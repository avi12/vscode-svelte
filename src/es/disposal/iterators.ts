// `Iterator.prototype[Symbol.dispose]` (ES2027), by which `using` closes an iterator
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";

/** Adds it where the engine lacks it. The symbol must be there. */
export function install() {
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
}
