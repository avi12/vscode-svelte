import { ownKeys } from "./reflect.ts";

/** What {@link define} adds to one object of the engine. */
interface Additions {
  target: object;
  /** Written as methods, so none of them can be constructed, as those of the engine. */
  members: object;
}

/**
 * Adds the members that `target` lacks, hidden from enumeration as the engine's own. One that is there stays as it is:
 * the extension host shares its globals with every other extension.
 */
export function define({ target, members }: Additions) {
  for (const key of ownKeys(members)) {
    const isNative = Object.hasOwn(target, key);
    if (!isNative) {
      Object.defineProperty(target, key, {
        ...Object.getOwnPropertyDescriptor(members, key),
        enumerable: false
      });
    }
  }
}

/** A constructor that {@link defineConstructor} adds. */
interface Constructor {
  /** Set by hand, since a minifier renames what the code calls it. */
  name: string;
  create(): object;
}

/** Adds a global constructor that the engine lacks; `create` runs only then. */
export function defineConstructor({ name, create }: Constructor) {
  const isNative = Object.hasOwn(globalThis, name);
  if (isNative) {
    return;
  }

  const added = create();
  Object.defineProperty(added, "name", {
    value: name,
    configurable: true
  });
  define({
    target: globalThis,
    members: {
      [name]: added
    }
  });
}
