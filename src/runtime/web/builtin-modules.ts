// The web runner's instances of the builtins `builtins.cjs` names, as an import of each answers

// The npm package, as `events` alone would name Node's own, which a web worker lacks
import events from "events/events.js";
import * as path from "pathe";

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

/** What an import of a builtin answers; nothing for any other specifier. */
export function builtinModule(specifier: string): object | undefined {
  const name = specifier.replace(/^node:/u, "");
  const key = name === "path/posix" ? "path" : name;
  return Object.entries(MODULES).find(([known]) => known === key)?.[1];
}
