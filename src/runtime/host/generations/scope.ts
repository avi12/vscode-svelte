// What the parts of the generations share: what they were made with, and what they hold of what runs

import type * as lifecycleTypes from "#runtime/entrypoints/lifecycle.ts";
import type { Log } from "#runtime/host/log.ts";
import type { OperationsPort } from "#runtime/host/state/generation/operation-step.ts";
import type { ExtensionContext, LiveGenerations, Running } from "#runtime/host/state/generation/types.ts";
import type { GenerationClock, Tag } from "#runtime/relay/generation-clock.ts";
import type { ApiSlot } from "#runtime/swap/public-api.ts";

/** What the parts of the generations work on. */
export interface GenerationsScope {
  context: ExtensionContext;
  live: LiveGenerations;
  log: Log;
  clock: GenerationClock;
  /** The relay's `fetch`. */
  fetchAs: ((tag: Tag) => typeof fetch) | undefined;
  /** Where the extension's `exports` live, which VS Code holds for its whole life. */
  slot: ApiSlot;
  /** The registry of in-flight operations. */
  operations: OperationsPort | undefined;
  /** Tells `dev` what a swap left running, and when it ends. */
  report: (line: object) => void;
  /** The entrypoints, by name. */
  running: Map<string, Running>;
  /** What was said about the manifest already. */
  reported: Set<string>;
  /** Entries stopped while an operation of theirs still runs, which owe a `deactivate`. */
  lingering: Set<Running>;
}

/** Required at each use, so what runs after a signal is the version on disk. */
export function lifecycle() {
  const found: typeof lifecycleTypes = require("#runtime/entrypoints/lifecycle.ts");
  return found;
}

/** Swaps out an entrypoint's code: what it aborts from now on is left for the next generation to take over. */
export function retire({
  clock,
  name,
  generation = clock.next()
}: {
  clock: GenerationClock;
  name: string;
  /** The one that comes next. */
  generation?: number;
}) {
  clock.retire({
    scope: name,
    generation
  });
}
