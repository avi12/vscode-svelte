type Constructible = Parameters<typeof Reflect.construct>[0];

/**
 * `new fn(...args)`, but `made` is what is being made: its `prototype` is the instance's, and `new.target` is it. No
 * syntax says so, so this file alone may name `Reflect`.
 */
export function constructAs({ fn, args, made }: { fn: Constructible; args: unknown[]; made: Constructible }) {
  const instance: unknown = Reflect.construct(fn, args, made);
  return instance;
}
