// What the swapper is built from

/** What the swapper uses of either engine's runner. */
export interface ModuleRunner {
  /** What it evaluated, to question and invalidate. */
  evaluatedModules: HostModules & { invalidateModule(module: any): void };
  /** Evaluates a module, or answers its instance. */
  import: (file: string) => Promise<unknown>;
}
import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";
import type { Generations } from "#runtime/host/generations.ts";
import type { Log } from "#runtime/host/log.ts";
import type { HostModules } from "#runtime/host/module-graph.ts";
import type { SwapperState, LegacySwapperState } from "#runtime/host/state/states.ts";
import type { GenerationClock } from "#runtime/relay/generation-clock.ts";

/**
 *
 */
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
  /** What an earlier session's left. */
  state?: SwapperState | LegacySwapperState;
}
