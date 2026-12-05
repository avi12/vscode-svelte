// @ts-check
// The web runner's instances of the builtins `builtins.cjs` names, as an import of each answers
"use strict";
const events = require("events/");
const path = require("pathe");

const MODULES = {
  events: {
    ...events,
    EventEmitter: events,
    default: events
  },
  path: {
    ...path,
    default: path.posix
  }
};

/**
 * What an import of a builtin answers; nothing for any other specifier.
 * @param {string} specifier
 * @returns {object | undefined}
 */
function builtinModule(specifier) {
  const name = specifier.replace(/^node:/u, "");
  const key = name === "path/posix" ? "path" : name;
  return Object.entries(MODULES).find(([known]) => known === key)?.[1];
}

module.exports = { builtinModule };
