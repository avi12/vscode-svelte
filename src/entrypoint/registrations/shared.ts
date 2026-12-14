// State that several entrypoints of one extension share, such as a language feature's provider and an editor previews'
// `find`: made once for the extension, on the first ask, and kept as long as the extension's context lives
import type { ExtensionContext } from "vscode";

/**
 * Declares state the entrypoints share. Each entrypoint that imports the declaration asks it for the extension's
 * `context` and gets the one value, which `create` made on the first ask.
 *
 * @example
 * // shared.ts
 * export const sharedService = defineShared(context => createService(context));
 * // a language feature's createProvider and an editor previews' find both call:
 * sharedService(context).lookup(name);
 */
export function defineShared<Value>(create: (context: ExtensionContext) => Value) {
  const values = new WeakMap<ExtensionContext, { value: Value }>();
  function sharedOf(context: ExtensionContext) {
    const held = values.get(context);
    if (held) {
      return held.value;
    }

    const made = create(context);
    values.set(context, { value: made });
    return made;
  }

  return sharedOf;
}
