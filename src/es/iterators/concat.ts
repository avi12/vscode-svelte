// `Iterator.concat` (ES2026)
import { define } from "#es/shared/define.ts";
import { createHelper } from "#es/shared/iterator-helper.ts";
import { apply } from "#es/shared/reflect.ts";
import type { Callable } from "#es/shared/values.ts";
import { requireFunction, requireObject } from "#es/shared/values.ts";

/** One argument, with the method that opens it when its turn comes. */
interface Part {
  iterable: unknown;
  open: Callable;
}

function* valuesInTurn(parts: Part[]) {
  for (const { iterable, open } of parts) {
    const opened: Iterable<unknown> = { [Symbol.iterator]: () => apply(open, iterable, []) };
    for (const value of opened) {
      yield value;
    }
  }
}

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: Iterator,
    members: {
      concat(...iterables: Iterable<unknown>[]) {
        const parts = iterables.map(iterable => {
          requireObject(iterable);
          const open = iterable[Symbol.iterator];
          requireFunction(open);
          return {
            iterable,
            open
          };
        });
        return createHelper({
          steps: valuesInTurn(parts),
          sources: []
        });
      }
    }
  });
}
