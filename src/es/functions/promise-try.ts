// `Promise.try` (ES2025)
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";
import { requireObject } from "#es/shared/values.ts";

/** Adds it where the engine lacks it. */
export function install() {
  const { reject, resolve } = Promise;
  define({
    target: Promise,
    members: {
      try(callback: (...values: unknown[]) => unknown, ...values: unknown[]) {
        requireObject(this);
        let result: unknown;
        try {
          result = callback(...values);
        } catch (error) {
          return apply(reject, this, [error]);
        }

        return apply(resolve, this, [result]);
      }
    }
  });
}
