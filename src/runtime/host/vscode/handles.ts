/** An opaque id a page holds in place of a live VS Code object that cannot cross the bridge. */
export type HandleId = string;

/** The live objects of one generation, by id. */
export interface HandleRegistry {
  /** The id of `value`, the same one each time. */
  readonly handleFor: (value: object) => HandleId;
  /** The object an id stands for; nothing once it is released. */
  readonly resolve: (id: HandleId) => object | undefined;
  /** Forgets one handle (a component unmounted). */
  readonly release: (id: HandleId) => boolean;
  /** Forgets all (the generation ended). */
  readonly clear: () => void;
  readonly size: () => number;
}

/** A registry whose ids start with `prefix`, so ids of two generations never collide. */
export function createHandleRegistry(prefix: string): HandleRegistry {
  const byId = new Map<HandleId, object>();
  const ids = new WeakMap<object, HandleId>();
  let next = 0;

  return {
    handleFor(value) {
      const known = ids.get(value);
      if (known !== undefined) {
        return known;
      }

      next += 1;
      const id = `${prefix}:${next}`;
      ids.set(value, id);
      byId.set(id, value);
      return id;
    },
    resolve: id => byId.get(id),
    release(id) {
      const value = byId.get(id);
      if (value !== undefined) {
        ids.delete(value);
      }

      return byId.delete(id);
    },
    clear() {
      byId.clear();
    },
    size: () => byId.size
  };
}
