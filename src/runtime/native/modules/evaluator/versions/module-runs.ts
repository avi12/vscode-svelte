// What each run of a host module declared, from the moment it runs until a swap turns the program over to it: only then
// has what the older runs made stopped, and a run whose load failed is forgotten before anything reached it

import type { FunctionVersion } from "./forwarders.ts";
import type { Constructor } from "./instance-tracker.ts";

/** One run of one version of a module. */
export interface ModuleRun {
  /** The URL of the version. */
  url: string;
  /** Whether the load that ran it succeeded. */
  isApplied: boolean;
  /** The top-level functions it declared, by name. */
  functions: Map<string, FunctionVersion>;
  /** The top-level classes it declared, by name. */
  classes: Map<string, Constructor>;
}

/** What a settled swap does to a module: the program goes from its older runs to the newest. */
export interface TurnOver {
  id: string;
  older: ModuleRun[];
  newest: ModuleRun;
}

/** A version of a module. */
interface RunVersion {
  id: string;
  url: string;
}

/**
 * Keeps the runs of each module that a swap has not settled yet, and the one it settled last.
 *
 * @example
 * const runs = createModuleRuns();
 * runs.begin({ id: "/a.ts", url: "file:///a.ts?1" }).classes.set("Panel", Panel);
 * runs.end({ version: { id: "/a.ts", url: "file:///a.ts?1" }, isApplied: true });
 * const turned = runs.settle(new Set());
 */
export function createModuleRuns() {
  const modules: Map<string, ModuleRun[]> = new Map();
  return {
    begin({ id, url }: RunVersion) {
      const run: ModuleRun = {
        url,
        isApplied: false,
        functions: new Map(),
        classes: new Map()
      };
      modules.set(id, [...(modules.get(id) ?? []), run]);
      return run;
    },
    /** The load that ran a version is over. */
    end({ version: { id, url }, isApplied }: { version: RunVersion; isApplied: boolean }) {
      const runs = modules.get(id) ?? [];
      if (!isApplied) {
        modules.set(
          id,
          runs.filter(run => run.url !== url)
        );
        return;
      }

      for (const run of runs) {
        run.isApplied ||= run.url === url;
      }
    },
    /** A swap is over: what it does to each module, except those in `held`, whose older runs are still at work. */
    settle(held: ReadonlySet<string>) {
      const turned: TurnOver[] = [];
      for (const [id, runs] of modules) {
        const last = runs.findLastIndex(run => run.isApplied);
        const newest = runs[last];
        const isDue = newest !== undefined && last > 0 && !held.has(id);
        if (isDue) {
          modules.set(id, runs.slice(last));
          turned.push({
            id,
            older: runs.slice(0, last),
            newest
          });
        }
      }
      return turned;
    }
  };
}
