/**
 * The traps of a proxy that answers for `real` from an empty target (VS Code freezes its namespaces, and a proxy over a
 * frozen object may only answer its values); `read` answers each key.
 */
export function forwardingTraps({
  real,
  read
}: {
  real: Record<PropertyKey, unknown>;
  read: (key: string | symbol) => unknown;
}) {
  return {
    get: (_target: object, key: string | symbol) => read(key),
    set(_target: object, key: string | symbol, value: unknown) {
      real[key] = value;
      return true;
    },
    has: (_target: object, key: string | symbol) => key in real,
    ownKeys: () => [...Object.getOwnPropertyNames(real), ...Object.getOwnPropertySymbols(real)],
    getOwnPropertyDescriptor(_target: object, key: string | symbol) {
      const descriptor = Object.getOwnPropertyDescriptor(real, key);
      // Configurable, as the empty target lacks the key; an accessor, so listing keys runs no real getter
      return (
        descriptor && {
          configurable: true,
          enumerable: descriptor.enumerable ?? false,
          get: () => read(key)
        }
      );
    }
  };
}
