// `SuppressedError` (ES2027)
import { defineConstructor } from "#es/shared/define.ts";
import { construct } from "#es/shared/reflect.ts";

/** `length` of the constructor. */
const PARAMETER_COUNT = 3;

/** Hides the properties of an error from enumeration, as those that the engine sets. */
function hidden(values: Readonly<Record<string, unknown>>) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      {
        value,
        writable: true,
        enumerable: false,
        configurable: true
      }
    ])
  );
}

/** An error that was thrown while another one was on its way out. */
function createSuppressedError() {
  // A function, since it can be called without `new`; it has the three parameters that the language gives it
  function build(...[error, suppressed, message]: unknown[]) {
    const created: Error = construct(Error, message === undefined ? [] : [message], new.target ?? build);
    return Object.defineProperties(
      created,
      hidden({
        error,
        suppressed
      })
    );
  }

  Object.setPrototypeOf(build, Error);
  Object.defineProperties(build, {
    length: {
      value: PARAMETER_COUNT
    },
    prototype: {
      value: Object.create(
        Error.prototype,
        hidden({
          constructor: build,
          name: "SuppressedError",
          message: ""
        })
      ),
      writable: false
    }
  });
  return build;
}

/** Adds it where the engine lacks it. */
export function install() {
  defineConstructor({
    name: "SuppressedError",
    create: createSuppressedError
  });
}
