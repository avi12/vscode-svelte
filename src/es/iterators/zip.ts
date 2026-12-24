// `Iterator.zip` and `Iterator.zipKeyed` (ES2027)
import { define } from "#es/shared/define.ts";
import type { Source } from "#es/shared/iteration.ts";
import { advance, closeAll, closingOnError, sourceOf } from "#es/shared/iteration.ts";
import { createHelper } from "#es/shared/iterator-helper.ts";
import { apply, ownKeys } from "#es/shared/reflect.ts";
import { requireFunction, requireObject, shown } from "#es/shared/values.ts";

import type { Zipped } from "./zip-rows.ts";
import { rowsOf, ZipMode } from "./zip-rows.ts";

/** The options as the author wrote them. */
interface ZipOptions {
  mode?: unknown;
  /** Iterated by `zip`, and read by key by `zipKeyed`. */
  padding?: Readonly<Record<PropertyKey, unknown>>;
}

function isZipMode(mode: unknown): mode is ZipMode {
  return Object.values<unknown>(ZipMode).includes(mode);
}

/** Reads the options in the order the language does. `padding` is read only where it is used. */
function readOptions(options: ZipOptions) {
  requireObject(options);
  const { mode = ZipMode.SHORTEST } = options;
  if (!isZipMode(mode)) {
    throw new TypeError(`${shown(mode)} is not a mode: it takes "shortest", "longest" or "strict"`);
  }

  const { padding }: ZipOptions = mode === ZipMode.LONGEST ? options : {};
  if (padding !== undefined) {
    requireObject(padding);
  }

  return {
    mode,
    padding
  };
}

/** Calls the method that opens an iterable. */
function opened({ iterable, method }: { iterable: unknown; method: unknown }) {
  requireFunction(method);
  const iterator: Iterator<unknown> = apply(method, iterable, []);
  requireObject(iterator);
  return sourceOf(iterator);
}

/** The iterator of an iterable, or the iterator itself for one that is not iterable. A string is refused. */
function sourceIn(value: Partial<Iterable<unknown>> & Iterator<unknown>) {
  requireObject(value);
  const method = value[Symbol.iterator] ?? undefined;
  return method === undefined
    ? sourceOf(value)
    : opened({
        iterable: value,
        method
      });
}

/** The first `count` values of the padding, or fewer; a row takes `undefined` for the others. */
function paddingOf({ padding, count }: { padding: Readonly<Record<PropertyKey, unknown>>; count: number }) {
  const source = opened({
    iterable: padding,
    method: padding[Symbol.iterator]
  });
  const values: unknown[] = [];
  while (values.length < count) {
    const { result, isDone } = advance(source);
    if (isDone) {
      return values;
    }

    values.push(result.value);
  }

  closeAll({ sources: [source] });
  return values;
}

/** Opens every iterable in turn. An error closes those that are open. */
function openAll(iterables: Partial<Iterable<never>>) {
  const outer = opened({
    iterable: iterables,
    method: iterables[Symbol.iterator]
  });
  const sources: Source[] = [];
  for (;;) {
    const next = closingOnError({
      sources,
      step() {
        const { result, isDone } = advance(outer);
        return isDone ? undefined : { value: result.value };
      }
    });
    if (next === undefined) {
      return sources;
    }

    const source = closingOnError({
      sources: [outer, ...sources],
      step: () => sourceIn(next.value)
    });
    sources.push(source);
  }
}

/** Opens the iterable of every key, in the order of the keys. */
function openKeyed(iterables: Readonly<Record<PropertyKey, never>>) {
  const keys: PropertyKey[] = [];
  const sources: Source[] = [];
  for (const key of ownKeys(iterables)) {
    closingOnError({
      sources,
      step() {
        const isEnumerable = Object.getOwnPropertyDescriptor(iterables, key)?.enumerable ?? false;
        const value = isEnumerable ? iterables[key] : undefined;
        if (value !== undefined) {
          sources.push(sourceIn(value));
          keys.push(key);
        }
      }
    });
  }

  return {
    keys,
    sources
  };
}

function helperOf(zipped: Zipped) {
  return createHelper({
    steps: rowsOf(zipped),
    sources: zipped.sources
  });
}

/** Adds them where the engine lacks them. */
export function install() {
  define({
    target: Iterator,
    members: {
      zip(iterables: Partial<Iterable<never>>, options: ZipOptions = Object.create(null)) {
        requireObject(iterables);
        const { mode, padding } = readOptions(options);
        const sources = openAll(iterables);
        return helperOf({
          sources,
          mode,
          padding:
            padding === undefined
              ? []
              : closingOnError({
                  sources,
                  step: () =>
                    paddingOf({
                      padding,
                      count: sources.length
                    })
                }),
          finish: row => row
        });
      },
      zipKeyed(iterables: Readonly<Record<PropertyKey, never>>, options: ZipOptions = Object.create(null)) {
        requireObject(iterables);
        const { mode, padding } = readOptions(options);
        const { keys, sources } = openKeyed(iterables);
        return helperOf({
          sources,
          mode,
          padding: closingOnError({
            sources,
            step: () => keys.map(key => padding?.[key])
          }),
          finish(row) {
            const keyed: Record<PropertyKey, unknown> = Object.create(null);
            for (const [i, key] of keys.entries()) {
              keyed[key] = row[i];
            }

            return keyed;
          }
        });
      }
    }
  });
}
