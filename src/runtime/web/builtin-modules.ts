// The web runner's instances of the builtins `builtins.cjs` names, as an import of each answers

import * as events from "#runtime/web/shims/node-events.ts";
import * as path from "#runtime/web/shims/node-path.ts";

const MODULES = {
  events: {
    ...events,
    default: events.EventEmitter
  },
  path: {
    ...path,
    default: path.posix
  }
};

/** What an import of a builtin answers; nothing for any other specifier. */
export function builtinModule(specifier: string) {
  const name = specifier.replace(/^node:/u, "");
  const key = name === "path/posix" ? "path" : name;
  return Object.entries(MODULES).find(([known]) => known === key)?.[1];
}
