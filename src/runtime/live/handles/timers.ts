// The timer functions of a host module: the host's own, with each timer noted until it fires or is cleared

import type { OwningModule } from "./registry.ts";
import type { Handles } from "./registry.ts";

type Owner = Pick<Handles, "own" | "forget"> & Partial<Pick<Handles, "locateExport" | "latestExport" | "handedOver">>;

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

      // A callback that is an export of a module is called as the latest version of it, wherever the swap put it
      const location = handles.locateExport?.(callback);
      const key = location && `${location.id}#${location.name}#${schedule}#${String(rest[0])}`;
      const handed =
        key === undefined
          ? undefined
          : handles.handedOver?.({
              key,
              module: moduleOf()
            });
      if (handed !== undefined) {
        return handed;
      }

      function latest() {
        const found = location && handles.latestExport?.(location);
        return typeof found === "function" ? found : callback;
      }

      const task = isRepeating
        ? function tick(this: unknown, ...given: unknown[]) {
            return latest().apply(this, given);
          }
        : function fired(this: unknown, ...given: unknown[]) {
            handles.forget(handle);
            return latest().apply(this, given);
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
        module: moduleOf(),
        ...(location &&
          key !== undefined && {
            handover: {
              key,
              location
            }
          })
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
