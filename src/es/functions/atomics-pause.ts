// `Atomics.pause` (ES2027)
import { define } from "#es/shared/define.ts";
import { shown } from "#es/shared/values.ts";

/** Adds it where the engine lacks it. A processor hint cannot be given from here, so it only checks its argument. */
export function install() {
  define({
    target: Atomics,
    members: {
      pause(iterations: unknown = undefined) {
        const isAccepted = iterations === undefined || Number.isInteger(iterations);
        if (!isAccepted) {
          throw new TypeError(`${shown(iterations)} is not an integer`);
        }
      }
    }
  });
}
