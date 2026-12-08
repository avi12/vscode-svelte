// What a TypeScript server plugin's `create` changes on its language service host, so that it can be put back before
// `create` runs again. tsserver's host is the project itself, whose state `create` may move on, so only what a plugin
// patches is put back: methods, and flags it set to `true`
function isFunctionPatch({ value, get, set }: PropertyDescriptor) {
  return [value, get, set].some(part => typeof part === "function");
}

function isSame({ before, after }: Change) {
  return before?.value === after?.value && before?.get === after?.get && before?.set === after?.set;
}

interface Change {
  before: PropertyDescriptor | undefined;
  after: PropertyDescriptor | undefined;
}

function isPatch({ before, after }: Change) {
  const isAddedFlag = before === undefined && after?.value === true;
  const isChanged = !isSame({
    before,
    after
  });
  return isChanged && (isAddedFlag || [before, after].some(one => one && isFunctionPatch(one)));
}

function descriptorsOf(target: object) {
  const keys = [...Object.getOwnPropertyNames(target), ...Object.getOwnPropertySymbols(target)];
  return new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(target, key)]));
}

/** Runs `run`, which may patch `target`; `restore` undoes what no one patched over since. A throw restores at once. */
export function recordPatches<T>({ target, run }: { target: unknown; run: () => T }) {
  const patched = Object(target);
  const before = descriptorsOf(patched);

  function changes() {
    const after = descriptorsOf(patched);
    return Array.from(new Set([...before.keys(), ...after.keys()]), key => ({
      key,
      before: before.get(key),
      after: after.get(key)
    })).filter(isPatch);
  }

  function restorer(found: ReturnType<typeof changes>) {
    return () => {
      for (const { key, before: original, after } of found) {
        const isOurs = isSame({
          before: Object.getOwnPropertyDescriptor(patched, key),
          after
        });
        if (!isOurs) {
          continue;
        }

        if (original === undefined) {
          delete patched[key];
        } else {
          Object.defineProperty(patched, key, original);
        }
      }
    };
  }

  try {
    const result = run();
    return {
      result,
      restore: restorer(changes())
    };
  } catch (error) {
    restorer(changes())();
    throw error;
  }
}
