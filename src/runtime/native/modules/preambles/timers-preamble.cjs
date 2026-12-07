// @ts-check
// Gives a host module its own timer functions, as constants of the module, which note what it makes
"use strict";
const { usesBareName } = require("./bare-names.cjs");

const TIMER_NAMES = ["setTimeout", "setInterval", "setImmediate", "clearTimeout", "clearInterval", "clearImmediate"];

/**
 * What goes before a module's code, on its first line; nothing for one that uses no timer.
 * @param {{ code: string, timers: string }} parts `timers` is the expression that answers the module's functions.
 */
function timersPreamble({ code, timers }) {
  const used = TIMER_NAMES.filter(name =>
    usesBareName({
      code,
      name
    })
  );
  return used.length > 0 ? `const {${used.join(",")}}=${timers};` : "";
}

module.exports = { timersPreamble };
