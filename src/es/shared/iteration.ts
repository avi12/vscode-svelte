import { apply } from "./reflect.ts";
import { isObject, shown } from "./values.ts";

/** An iterator with its `next`, which the language reads only once. */
export interface Source {
  iterator: Iterator<unknown>;
  next: Iterator<unknown>["next"];
}

/** An error on its way out, told apart from none at all: `undefined` can be thrown too. */
interface Failure {
  error: unknown;
}

/** The record of an iterator that is an object already. */
export function sourceOf(iterator: Iterator<unknown>) {
  return {
    iterator,
    next: iterator.next
  } satisfies Source;
}

/**
 * What an iterator gives, for one `for...of`. The loop closes it when it ends early and leaves it alone
 * when `next` itself fails, which is what the language asks of every such method.
 */
export function valuesOf({ iterator, next }: Source) {
  return {
    [Symbol.iterator]: () => ({
      next() {
        const result: IteratorResult<unknown> = apply(next, iterator, []);
        return result;
      },
      return() {
        const close = iterator.return ?? undefined;
        const result: Pick<IteratorResult<unknown>, "value"> = close
          ? apply(close, iterator, [])
          : { value: undefined };
        return result;
      }
    })
  };
}

/** The next result of a source, with whether it is the last one. The value is still to be read. */
export function advance({ iterator, next }: Source) {
  const result: IteratorResult<unknown> = apply(next, iterator, []);
  if (!isObject(result)) {
    throw new TypeError(`${shown(result)} is not an iterator result`);
  }

  return {
    result,
    isDone: Boolean(result.done)
  };
}

/** Calls the `return` of an iterator, if it has one. */
function close({ iterator, isFailing }: { iterator: Iterator<unknown>; isFailing: boolean }) {
  const method = iterator.return ?? undefined;
  if (method === undefined) {
    return;
  }

  const result: unknown = apply(method, iterator, []);
  const isRefused = !isFailing && !isObject(result);
  if (isRefused) {
    throw new TypeError(`${shown(result)} is not an object`);
  }
}

/**
 * Closes several iterators, the last one first. The first error wins: that of `failure`, or that of the first `return`
 * that fails.
 */
export function closeAll({ sources, failure }: { sources: Iterable<Source>; failure?: Failure }) {
  let current = failure;
  for (const { iterator } of [...sources].toReversed()) {
    try {
      close({
        iterator,
        isFailing: current !== undefined
      });
    } catch (error) {
      current ??= { error };
    }
  }

  if (current) {
    throw current.error;
  }
}

/** Runs one step of a method; if it fails, the iterators that are open are closed and the error goes on. */
export function closingOnError<Result>({ sources, step }: { sources: Iterable<Source>; step(): Result }) {
  try {
    return step();
  } catch (error) {
    closeAll({
      sources,
      failure: {
        error
      }
    });
    throw error;
  }
}

/** Checks the arguments of a method before `next` is read: one that is refused closes the iterator. */
export function checkedArgument<Result>({ iterator, check }: { iterator: Iterator<unknown>; check(): Result }) {
  return closingOnError({
    sources: [
      {
        iterator,
        next: () => ({
          done: true,
          value: undefined
        })
      }
    ],
    step: check
  });
}
