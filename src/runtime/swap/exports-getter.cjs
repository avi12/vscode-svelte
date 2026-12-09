// @ts-check
// VS Code takes `exports` from `activate` once. Every extension reads them through the getter of one `Extension` class,
// so it is the one place where a later value can be answered
"use strict";

/** On the replaced getter: who answers for which extension, shared by every copy of this module. */
const READERS = Symbol.for("vscode-svelte.exports-readers");

/**
 * Has `read` answer the `exports` of the extension `id`, given what VS Code holds.
 * @param {{ extension: unknown, id: string, read: (held: unknown) => unknown }} parts
 * @returns {boolean} Whether the object has such a getter
 */
function redirectExports({ extension, id, read }) {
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

    const readers =
      Object(original)[READERS] ??
      replace({
        owner,
        descriptor,
        original
      });
    readers.set(id.toLowerCase(), read);
    return true;
  }
  return false;
}

/**
 * @param {{ owner: object, descriptor: PropertyDescriptor, original: () => unknown }} parts
 * @returns {Map<string, (held: unknown) => unknown>}
 */
function replace({ owner, descriptor, original }) {
  /** @type {Map<string, (held: unknown) => unknown>} */
  const readers = new Map();
  /** @this {{ id?: unknown }} */
  function get() {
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

module.exports = { redirectExports };
