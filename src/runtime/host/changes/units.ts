// Which of what a session hands over a change of the runtime's modules makes stale. Paths are from the runtime's folder;
// one that ends in `/` names every module below it

/**
 * What the running entrypoints hold the code of, so its change starts them all anew along with everything else. The
 * rest of what they hold is in `swap/kernel.cjs`'s store, whose stand-ins run each new version.
 */
const HELD_BY_ENTRYPOINTS = ["swap/kernel.cjs", "web/shims/async-hooks.cjs", "web/relay.cjs"];
/** The relay and what it is made of, which a session replaces under the running entrypoints. */
const RELAY = ["relay/", "native/runnable-copy.cjs", "host/import-from-folder.cjs"];
/** The module runner and what the entrypoints run through, whose change starts them anew with a new runner. */
const RUNNER = [
  "companions/",
  "native/",
  "entrypoints/",
  "host/import-from-folder.cjs",
  // Its callers are the entrypoints' own registrations
  "live/kept/opened/defined-box.cjs",
  // Bound into each module as it runs
  "live/handles/timers.cjs",
  "web/runner.cjs",
  "web/builtins.cjs",
  "web/builtin-modules.cjs",
  "web/shims/"
];

function isAnyIn({
  modules,
  unit
}: {
  /** The changed ones */
  modules: string[];
  unit: string[];
}) {
  return modules.some(name => unit.some(part => (part.endsWith("/") ? name.startsWith(part) : name === part)));
}

/**
 * Says which units of the runtime a change makes stale.
 * @param modules - The changed ones
 */
export function staleUnits(modules: string[]) {
  return {
    isEverything: isAnyIn({
      modules,
      unit: HELD_BY_ENTRYPOINTS
    }),
    isRelay: isAnyIn({
      modules,
      unit: RELAY
    }),
    isRunner: isAnyIn({
      modules,
      unit: RUNNER
    })
  };
}
