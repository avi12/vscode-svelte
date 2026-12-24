// `Error.isError` (ES2026)
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";
import { isObject } from "#es/shared/values.ts";

const ERROR = "[object Error]";

function nameOf(value: object) {
  const name: unknown = apply(Object.prototype.toString, value, []);
  return name;
}

/**
 * What tells an error from an object that only looks like one. Node has it as a function; elsewhere the name that the
 * language gives an error tells, unless the object has a tag that hides it. Its copy has none.
 */
function isErrorObject(value: object) {
  const isNode = typeof process === "object" && typeof process.getBuiltinModule === "function";
  if (isNode) {
    return process.getBuiltinModule("node:util").types.isNativeError(value);
  }

  const isTagged = Symbol.toStringTag in value;
  if (!isTagged) {
    return nameOf(value) === ERROR;
  }

  try {
    // Every error has a stack of its own, and nothing else is worth a copy
    return Object.hasOwn(value, "stack") && nameOf(structuredClone(value)) === ERROR;
  } catch {
    return false;
  }
}

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: Error,
    members: {
      isError(value: unknown) {
        const isException = typeof DOMException === "function" && value instanceof DOMException;
        return isException || (isObject(value) && isErrorObject(value));
      }
    }
  });
}
