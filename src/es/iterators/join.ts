// `Iterator.prototype.join` (ES2027)
import { define } from "#es/shared/define.ts";
import { checkedArgument, sourceOf, valuesOf } from "#es/shared/iteration.ts";
import { requireObject } from "#es/shared/values.ts";

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: Iterator.prototype,
    members: {
      join(this: Iterator<unknown>, separator: unknown) {
        requireObject(this);
        // A template literal refuses a symbol, as the language's own conversion does and `String()` does not
        const text = checkedArgument({
          iterator: this,
          check: () => (separator === undefined ? "," : `${separator}`)
        });
        let joined = "";
        let isFirst = true;
        for (const value of valuesOf(sourceOf(this))) {
          joined += isFirst ? "" : text;
          joined += value === undefined || value === null ? "" : `${value}`;
          isFirst = false;
        }

        return joined;
      }
    }
  });
}
