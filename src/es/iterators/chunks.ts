// `Iterator.prototype.chunks` and `Iterator.prototype.windows` (ES2027)
import { define } from "#es/shared/define.ts";
import { checkedArgument, sourceOf, valuesOf } from "#es/shared/iteration.ts";
import { createHelper } from "#es/shared/iterator-helper.ts";
import { requireObject, shown } from "#es/shared/values.ts";

const LARGEST_SIZE = 4_294_967_295;
const ONLY_FULL = "only-full";
const ALLOW_PARTIAL = "allow-partial";

interface Slices {
  values: Iterable<unknown>;
  size: number;
}

/** The size as a number; anything else than an integer that an array can have as its length is refused. */
function sizeOf(size: unknown) {
  const isInteger = typeof size === "number" && Number.isInteger(size);
  if (!isInteger) {
    throw new TypeError(`${shown(size)} is not an integer`);
  }

  const isInRange = size >= 1 && size <= LARGEST_SIZE;
  if (!isInRange) {
    throw new RangeError(`${size} is not between 1 and ${LARGEST_SIZE}`);
  }

  return size;
}

function* chunksOf({ values, size }: Slices) {
  let chunk: unknown[] = [];
  for (const value of values) {
    chunk.push(value);

    if (chunk.length === size) {
      yield chunk;
      chunk = [];
    }
  }

  if (chunk.length > 0) {
    yield chunk;
  }
}

function* windowsOf({ values, size, isPartialAllowed }: Slices & { isPartialAllowed: boolean }) {
  const recent: unknown[] = [];
  for (const value of values) {
    if (recent.length === size) {
      recent.shift();
    }

    recent.push(value);

    if (recent.length === size) {
      yield [...recent];
    }
  }

  const isPartial = recent.length > 0 && recent.length < size;
  if (isPartialAllowed && isPartial) {
    yield recent;
  }
}

/** Adds them where the engine lacks them. */
export function install() {
  define({
    target: Iterator.prototype,
    members: {
      chunks(this: Iterator<unknown>, chunkSize: unknown) {
        requireObject(this);
        const size = checkedArgument({
          iterator: this,
          check: () => sizeOf(chunkSize)
        });
        const source = sourceOf(this);
        return createHelper({
          steps: chunksOf({
            values: valuesOf(source),
            size
          }),
          sources: [source]
        });
      },
      windows(this: Iterator<unknown>, windowSize: unknown, undersized: unknown = ONLY_FULL) {
        requireObject(this);
        const size = checkedArgument({
          iterator: this,
          check() {
            const checked = sizeOf(windowSize);
            const isKnown = undersized === ONLY_FULL || undersized === ALLOW_PARTIAL;
            if (!isKnown) {
              throw new TypeError(`${shown(undersized)} is neither "${ONLY_FULL}" nor "${ALLOW_PARTIAL}"`);
            }

            return checked;
          }
        });
        const source = sourceOf(this);
        return createHelper({
          steps: windowsOf({
            values: valuesOf(source),
            size,
            isPartialAllowed: undersized === ALLOW_PARTIAL
          }),
          sources: [source]
        });
      }
    }
  });
}
