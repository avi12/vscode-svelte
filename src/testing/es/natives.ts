// Takes APIs away from the process that a test runs in, so that a polyfill has something to do on every version of
// Node. Each test file runs in a process of its own
import assert from "node:assert/strict";

const SYMBOL_KEY = /\[Symbol\.(?<name>\w+)\]$/u;

/** The one intrinsic of these that no global leads to. */
const asyncIteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}.prototype));

/** Where the member written as `Iterator.prototype.join` is: the object that has it, and its key there. */
function locate(name: string) {
  const symbol = SYMBOL_KEY.exec(name)?.groups?.["name"];
  const path = name.replace(SYMBOL_KEY, "").split(".");
  const last = symbol === undefined ? path.pop() : undefined;
  const key = last ?? Object.getOwnPropertyDescriptor(Symbol, symbol ?? "")?.value;
  let holder = Object(globalThis);
  for (const step of path) {
    holder =
      step === "AsyncIterator"
        ? { prototype: asyncIteratorPrototype }
        : Object.getOwnPropertyDescriptor(holder, step)?.value;
  }
  return {
    holder,
    key
  };
}

/** The descriptor of a member, or `undefined` where the engine lacks it. */
export function descriptorOf(name: string) {
  const { holder, key } = locate(name);
  return Object.getOwnPropertyDescriptor(holder, key);
}

/** Deletes the members, and fails for one that cannot go. */
export function removeNatives(names: readonly string[]) {
  for (const name of names) {
    const { holder, key } = locate(name);
    assert.ok(delete holder[key], name);
  }
}
