// What the swapper is built from

import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";
import type { Generations } from "#runtime/host/generations.ts";
import type { Log } from "#runtime/host/log.ts";
import type { HostModule, HostModules } from "#runtime/host/module-graph.ts";
import type { createReporter } from "#runtime/host/problems/reporter.ts";
import type { LegacySwapperState, SwapperState } from "#runtime/host/state/states.ts";
import type { GenerationClock } from "#runtime/relay/generation-clock.ts";

/** What the swapper uses of either engine's runner. */
export interface ModuleRunner {
  /** What it evaluated, to question and invalidate. */
  evaluatedModules: HostModules & { invalidateModule(module: HostModule): void };
  /** Evaluates a module, or answers its instance. */
  import: (file: string) => Promise<unknown>;
  /**
   * A swap is over: what forwards to the newest version of a function may now, but for the modules in `held`, by id,
   * which an entrypoint whose latest code failed still runs an older version of.
   */
  settle?: ((outcome: { held: ReadonlySet<string> }) => void) | undefined;
}

/** What a swapper is built from. */
export interface SwapperParts {
  /** The one that evaluates the host modules now. */
  runner: () => ModuleRunner;
  /** Starts a runner with the configuration as it is now. */
  replaceRunner: () => Promise<void>;
  /** What runs the entrypoints. */
  generations: Generations;
  /** Tells the generations apart. */
  clock: GenerationClock;
  /** Attributes what a task registers to an entrypoint. */
  runInScope: <T>(parts: { scope: string; task: () => T }) => T;
  /** Writes to the output channel. */
  log: Log;
  /** The extension folder. */
  root: string;
  /** The entrypoints on disk now. */
  discover: () => HostEntrypoint[];
  /** Awaited before entrypoints start: their contributions must be there. */
  beforeStart?: () => Promise<unknown>;
  /** Tells the feed and the notification what each batch left standing or applied. */
  reporter?: ReturnType<typeof createReporter> | undefined;
  /** What an earlier session's left. */
  state?: SwapperState | LegacySwapperState;
}
