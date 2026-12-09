// The timer functions of a host module: the host's own, with each timer noted until it fires or is cleared

import type { OwningModule } from "./registry.ts";
import type { Handles } from "./registry.ts";

type Owner = Pick<Handles, "own" | "forget">;

/**
 *
 */
export function createTimers({
  handles,
  moduleOf = () => undefined
}: {
  handles: Owner;
  /** The module being evaluated, which then owns the timer. */
  moduleOf?: () => OwningModule | undefined;
}) {
  /** `setTimeout` or `setImmediate`, or with `isRepeating`, `setInterval`. */
  function scheduler({
    schedule,
    cancel,
    isRepeating = false
  }: {
    schedule: string;
    cancel: string;
    isRepeating?: boolean;
  }) {
    /** @param args - The callback, then what the host's own takes */
    return function schedules(...args: any[]) {
      const host = Object(globalThis);
      const [callback, ...rest] = args;
      if (typeof callback !== "function") {
        return host[schedule](...args);
      }

      const handle: unknown = host[schedule](
        isRepeating
          ? callback
          : function fired(this: unknown, ...given: unknown[]) {
              handles.forget(handle);
              return callback.apply(this, given);
            },
        ...rest
      );
      handles.own({
        handle,
        cancel: () => host[cancel](handle),
        module: moduleOf()
      });
      return handle;
    };
  }

  function canceller(cancel: string) {
    return (handle: unknown) => {
      handles.forget(handle);
      Object(globalThis)[cancel](handle);
    };
  }

  return {
    setTimeout: scheduler({
      schedule: "setTimeout",
      cancel: "clearTimeout"
    }),
    setInterval: scheduler({
      schedule: "setInterval",
      cancel: "clearInterval",
      isRepeating: true
    }),
    setImmediate: scheduler({
      schedule: "setImmediate",
      cancel: "clearImmediate"
    }),
    clearTimeout: canceller("clearTimeout"),
    clearInterval: canceller("clearInterval"),
    clearImmediate: canceller("clearImmediate")
  };
}
