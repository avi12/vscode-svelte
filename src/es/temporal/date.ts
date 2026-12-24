// `Date.prototype.toTemporalInstant` (ES2027)
import { toTemporalInstant } from "temporal-polyfill/full";

import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: Date.prototype,
    members: {
      toTemporalInstant() {
        return apply(toTemporalInstant, this, []);
      }
    }
  });
}
