// Gives a host module its own timer functions, as constants of the module, which note what it makes

import { usesBareName } from "./bare-names.ts";

const TIMER_NAMES = ["setTimeout", "setInterval", "setImmediate", "clearTimeout", "clearInterval", "clearImmediate"];

/**
 * What goes before a module's code, on its first line; nothing for one that uses no timer.
 * @param parts - `timers` is the expression that answers the module's functions.
 */
export function timersPreamble({ code, timers }: { code: string; timers: string }) {
  const used = TIMER_NAMES.filter(name =>
    usesBareName({
      code,
      name
    })
  );
  return used.length > 0 ? `const {${used.join(",")}}=${timers};` : "";
}
