// The types of the objects `createStore` makes from implementations that take a record first

/** Untyped parameters are inferred as `never`, which the stand-in takes anything for. */
type Open<Args> = { [Index in keyof Args]: [Args[Index]] extends [never] ? unknown : Args[Index] };

/** Accessors that read from the record. */
export type Getters<Bound> = Record<string, (record: Bound) => unknown>;
/** Accessors that write to the record. */
export type Setters<Bound> = Record<string, (record: Bound, value: never) => void>;
/** Methods that run on the record. */
export type Methods<Bound> = Record<string, (record: Bound, ...args: never[]) => unknown>;

/** The object a facade answers: each member without its record. */
export type Facade<Get, Set, Call> = {
  [Key in keyof Call]: Call[Key] extends (record: never, ...args: infer Args) => infer Answer
    ? (...args: Open<Args>) => Answer
    : never;
} & {
  -readonly [Key in keyof Get]: Get[Key] extends (record: never) => infer Value ? Value : never;
} & {
  [Key in keyof Set]: Set[Key] extends (record: never, value: infer Value) => void ? Value : never;
};

/** The traps of a proxy, each given the record in place of the target. */
export type Traps<Bound> = {
  [Name in keyof ProxyHandler<object>]?: Required<ProxyHandler<object>>[Name] extends (
    target: object,
    ...args: infer Args
  ) => infer Answer
    ? (record: Bound, ...args: Args) => Answer
    : never;
};
