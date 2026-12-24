// `Iterator.prototype.includes` (ES2027)
import { define } from "#es/shared/define.ts";
import { checkedArgument, sourceOf, valuesOf } from "#es/shared/iteration.ts";
import { requireObject, shown } from "#es/shared/values.ts";

/** The number of values to skip; anything else than a count or an infinity is refused. */
function countOf(count: unknown) {
  const isCount = typeof count === "number" && (Number.isInteger(count) || Math.abs(count) === Infinity);
  if (!isCount) {
    throw new TypeError(`${shown(count)} is not an integer`);
  }

  const isInRange = count >= 0 && (count === Infinity || count <= Number.MAX_SAFE_INTEGER);
  if (!isInRange) {
    throw new RangeError(`${count} is not between 0 and ${Number.MAX_SAFE_INTEGER}`);
  }

  return count;
}

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: Iterator.prototype,
    members: {
      includes(this: Iterator<unknown>, searchElement: unknown, skippedElements: unknown = 0) {
        requireObject(this);
        let toSkip = checkedArgument({
          iterator: this,
          check: () => countOf(skippedElements)
        });
        for (const value of valuesOf(sourceOf(this))) {
          // `Array.prototype.includes` compares as this method does: NaN is found, and both zeros are one
          const isFound = toSkip === 0 && [value].includes(searchElement);
          if (isFound) {
            return true;
          }

          toSkip = Math.max(toSkip - 1, 0);
        }

        return false;
      }
    }
  });
}
