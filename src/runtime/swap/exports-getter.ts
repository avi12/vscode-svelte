// VS Code takes `exports` from `activate` once. Every extension reads them through the getter of one `Extension` class,
// so it is the one place where a later value can be answered

import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";

/** On the replaced getter: who answers for which extension, shared by every copy of this module. */
const READERS = Symbol.for("vscode-svelte.exports-readers");

type Reader = (held: unknown) => unknown;

/** A getter this module already replaced, whichever copy of it did. */
const isReplaced = lazyGuard(z =>
  z.custom<{ [READERS]: Map<string, Reader> }>(
    value => typeof value === "function" && membersOf(value)[READERS] instanceof Map
  )
);

/**
 * Has `read` answer the `exports` of the extension `id`, given what VS Code holds.
 * @returns Whether the object has such a getter
 */
export function redirectExports({ extension, id, read }: { extension: unknown; id: string; read: Reader }) {
  if (typeof extension !== "object" || extension === null) {
    return false;
  }

  for (let owner = extension; owner && owner !== Object.prototype; owner = Object.getPrototypeOf(owner)) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, "exports");
    if (!descriptor) {
      continue;
    }

    const original = descriptor.get;
    const isReplaceable = original !== undefined && descriptor.configurable === true;
    if (!isReplaceable) {
      return false;
    }

    const readers = isReplaced(original)
      ? original[READERS]
      : replace({
          owner,
          descriptor,
          original
        });
    readers.set(id.toLowerCase(), read);
    return true;
  }
  return false;
}

function replace({
  owner,
  descriptor,
  original
}: {
  owner: object;
  descriptor: PropertyDescriptor;
  original: () => unknown;
}) {
  const readers: Map<string, Reader> = new Map();

  function get(this: { id?: unknown }) {
    const held = original.call(this);
    const reader = readers.get(String(this.id).toLowerCase());
    return reader ? reader(held) : held;
  }
  Object.assign(get, { [READERS]: readers });
  Object.defineProperty(owner, "exports", {
    ...descriptor,
    get
  });
  return readers;
}
