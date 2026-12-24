// What TypeScript 6.0 does not declare yet, in the words of 7.1

import "./typescript-7.d.ts";

type ZipInput<T> = (Iterable<T> | Iterator<T>) & object;

type ZipYield<T> = T extends ZipInput<infer U> ? U : never;

interface ZipShortestOptions {
  /** The rows end with the first iterable that does; with `"strict"`, all of them must end at once. */
  mode?: "shortest" | "strict" | undefined;
}

interface ZipLongestOptions<P> {
  /** The rows go on until the last iterable has ended. */
  mode: "longest";
  /** What stands in for the values of each iterable that has ended; `undefined` if nothing does. */
  padding?: P | undefined;
}

declare global {
  interface IteratorObject<T, TReturn, TNext> {
    /** Creates an iterator of arrays of `chunkSize` values each; the last one may be shorter. */
    chunks(chunkSize: number): IteratorObject<T[], undefined, unknown>;
    /** The text of all values with the separator between them, a comma if none is given. */
    join(separator?: string): string;
    /** Whether a value is among those that come after the first `skippedElements`. */
    includes(searchElement: T, skippedElements?: number): boolean;
  }

  interface IteratorConstructor {
    /** Creates an iterator of the values of every iterable in turn. */
    concat<T extends readonly unknown[] | []>(
      ...iterables: { -readonly [K in keyof T]: Iterable<T[K]> & object }
    ): IteratorObject<T[number], undefined, unknown>;
    /** Creates an iterator of rows, each an array with one value of every iterable. */
    zip<T extends readonly ZipInput<unknown>[] | []>(
      iterables: T,
      options?: ZipShortestOptions
    ): IteratorObject<{ -readonly [K in keyof T]: ZipYield<T[K]> }, undefined, unknown>;
    zip<T extends readonly ZipInput<unknown>[] | []>(
      iterables: T,
      options: ZipLongestOptions<ZipInput<unknown>>
    ): IteratorObject<{ -readonly [K in keyof T]: ZipYield<T[K]> | undefined }, undefined, unknown>;
    zip<T>(
      iterables: Iterable<ZipInput<T>> & object,
      options?: ZipShortestOptions
    ): IteratorObject<T[], undefined, unknown>;
    zip<T>(
      iterables: Iterable<ZipInput<T>> & object,
      options: ZipLongestOptions<ZipInput<unknown>>
    ): IteratorObject<(T | undefined)[], undefined, unknown>;
    /** Creates an iterator of rows, each an object with one value of every iterable under its key. */
    zipKeyed<T extends Readonly<Record<PropertyKey, ZipInput<unknown> | undefined>>>(
      iterables: T,
      options?: ZipShortestOptions
    ): IteratorObject<{ -readonly [K in keyof T]: ZipYield<T[K]> }, undefined, unknown>;
    zipKeyed<T extends Readonly<Record<PropertyKey, ZipInput<unknown> | undefined>>>(
      iterables: T,
      options: ZipLongestOptions<{ readonly [K in keyof T]?: unknown }>
    ): IteratorObject<{ -readonly [K in keyof T]: ZipYield<T[K]> | undefined }, undefined, unknown>;
  }

  interface Math {
    /** The sum of the numbers, rounded once at the end, so that no order of them loses digits on the way. */
    sumPrecise(items: Iterable<number>): number;
  }

  /** A piece of JSON that `JSON.stringify` writes as it is. */
  interface RawJSON {
    readonly rawJSON: string;
  }

  interface JSON {
    /** As before, but the reviver also gets the text that a primitive value was written as. */
    parse(text: string, reviver?: (this: any, key: string, value: any, context: { source?: string }) => any): any;
    /** Makes a value that `JSON.stringify` writes as the given text, which must be the JSON of a primitive value. */
    rawJSON(text: string): RawJSON;
    isRawJSON(value: unknown): value is RawJSON;
  }
}
