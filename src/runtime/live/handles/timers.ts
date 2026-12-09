// The timer functions of a host module: the host's own, with each timer noted until it fires or is cleared

import type { OwningModule } from "./registry.ts";
import type { Handles } from "./registry.ts";

type Owner = Pick<Handles, "own" | "forget">;

type ScheduleName = "setTimeout" | "setInterval" | "setImmediate";
type CancelName = "clearTimeout" | "clearInterval" | "clearImmediate";

/** The host's timer functions, as this calls them. */
interface HostTimer {
  call(...args: unknown[]): unknown;
}

/** Calls the host's own timer function of that name, as it is now. */
function callHost({ name, args }: { name: ScheduleName | CancelName; args: unknown[] }) {
  const host: Record<ScheduleName | CancelName, HostTimer["call"]> = globalThis;
  return host[name](...args);
}

/** Makes the timer functions that note their handles. */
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
    schedule: ScheduleName;
    cancel: CancelName;
    isRepeating?: boolean;
  }) {
    /**
     * Schedules, and notes the handle.
     * @param args - The callback, then what the host's own takes
     */
    return function schedules(...args: unknown[]) {
      const [callback, ...rest] = args;
      if (typeof callback !== "function") {
        return callHost({
          name: schedule,
          args
        });
      }

      const task = isRepeating
        ? callback
        : function fired(this: unknown, ...given: unknown[]) {
            handles.forget(handle);
            return callback.apply(this, given);
          };
      const handle = callHost({
        name: schedule,
        args: [task, ...rest]
      });
      handles.own({
        handle,
        cancel: () =>
          callHost({
            name: cancel,
            args: [handle]
          }),
        module: moduleOf()
      });
      return handle;
    };
  }

  function canceller(cancel: CancelName) {
    return (handle: unknown) => {
      handles.forget(handle);
      callHost({
        name: cancel,
        args: [handle]
      });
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
