// Turns edits into new generations of the entrypoints they made stale, re-evaluating only those modules

import path from "node:path";
import { performance } from "node:perf_hooks";

import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";

import { modulesNaming, modulesReading } from "./changes/named-files.ts";
import { isPlan, planSwap } from "./changes/plan.ts";
import { forwardExports } from "./forward-exports.ts";
import { describeError } from "./log.ts";
import { collectStaleModules, modulesReachedFrom } from "./module-graph.ts";
import type { HostModule } from "./module-graph.ts";
import { AppliedKind } from "./problems/feed.ts";
import { fail, ok, Reason } from "./state/result.ts";
import {
  adoptSwapperState,
  createSwapperState,
  EditStatus,
  EntryStatus,
  failedEdits,
  failedNames
} from "./state/states.ts";
import type { LegacySwapperState, SwapperState as statesSwapperState } from "./state/states.ts";
import { SwapperEffect, SwapperEvent } from "./state/swapper/names.ts";
import type { SwapperEffectData, SwapperEventData } from "./state/swapper/names.ts";
import type { SwapperParts } from "./state/swapper/parts.ts";
import { describeModules, elapsedMilliseconds } from "./state/swapper/report.ts";
import { answerOf, apply, dispatch } from "./state/swapper/shell.ts";

/** What a later session's swapper takes over: the tables, or the sets an earlier version of the runtime left. */
export type SwapperState = statesSwapperState | LegacySwapperState;

/**
 * Re-evaluates edited modules one batch at a time: edits that arrive mid-swap wait for the next batch, so
 * nothing is invalidated while an import runs.
 */
export function createSwapper({
  runner,
  replaceRunner,
  generations,
  clock,
  runInScope,
  log,
  root,
  discover,
  beforeStart,
  reporter,
  state: handed = createSwapperState()
}: SwapperParts) {
  const state = adoptSwapperState(handed);
  // Rebuilt from what runs, so a new version of this module takes over a machine that is whole
  for (const name of generations.names()) {
    if (!state.entries.has(name)) {
      state.entries.set(name, EntryStatus.RUNNING);
    }
  }
  /** The first line of what each entrypoint's import threw last, for the build error's notification. */
  const importErrors = new Map<string, string>();
  let queue = Promise.resolve();
  let isFlushQueued = false;
  let isClosed = false;
  /** What each replaced version exported, which work still running holds, until it is pointed at what runs now. */
  let replaced: Pick<HostModule, "id" | "exports">[] = [];
  /** What the running batch works on: the effects read it, as they are plain data. */

  let batch: {
    startedAt: number;
    staleModules: Set<HostModule>;
    entrypoints: Map<string, HostEntrypoint>;
  } = {
    startedAt: 0,
    staleModules: new Set(),
    entrypoints: new Map()
  };

  function enqueue(task: () => Promise<void>) {
    queue = queue
      .then(task)
      .catch(error => log(describeError(error)))
      .then(reportBatch);
    return queue;
  }

  /** Raises the build error that stands after a batch, or recovers it and says what was applied. */
  function reportBatch() {
    if (reporter === undefined) {
      return;
    }

    const failures = [
      ...failedEdits(state).map(id => path.relative(root, id).split(path.sep).join("/")),
      ...failedNames(state).map(name => `${name}: ${importErrors.get(name) ?? "did not start"}`)
    ];
    try {
      const line = reporter.batchEnded({
        failures,
        applied:
          batch.staleModules.size === 0
            ? undefined
            : {
                kind: AppliedKind.SWAP,
                summary: `host: ${describeModules({
                  root,
                  modules: batch.staleModules
                })} (${elapsedMilliseconds(batch.startedAt)} ms)`
              }
      });
      if (line !== undefined) {
        log(line);
      }
    } catch (error) {
      log(
        `The problem report failed
${describeError(error)}`
      );
    }
  }

  function send(event: SwapperEventData) {
    return dispatch({
      state,
      event,
      handlers,
      log
    });
  }

  function entrypointsNamed(names: string[]) {
    return discover().filter(({ name }) => names.includes(name));
  }

  const handlers: Record<string, (effect: SwapperEffectData) => unknown> = {
    [SwapperEffect.LOG]: ({ message }) => log(String(message)),
    [SwapperEffect.PLAN]({ ids = [] }) {
      const { evaluatedModules } = runner();
      const staleModules = collectStaleModules({
        evaluatedModules,
        ids
      });
      batch.staleModules = staleModules;
      return planSwap({
        state: {
          discovered: discover(),
          running: new Map(generations.names().map(name => [name, generations.fileOf(name) ?? ""])),
          failed: failedNames(state),
          failedEdits: failedEdits(state),
          staleFiles: [...staleModules].map(module => path.resolve(module.file))
        },
        changes: {
          ids
        }
      });
    },
    [SwapperEffect.INVALIDATE]({ ids = [] }) {
      const { evaluatedModules } = runner();
      for (const module of collectStaleModules({
        evaluatedModules,
        ids
      })) {
        replaced.push({
          id: module.id,
          exports: module.exports
        });
        evaluatedModules.invalidateModule(module);
      }
    },
    [SwapperEffect.STOP_ENTRY]: ({ name = "" }) => generations.stop(name),
    [SwapperEffect.START_ALL]: ({ names = [] }) => startAll(entrypointsNamed(names)),
    [SwapperEffect.IMPORT_ENTRY]: ({ name = "" }) => start(batch.entrypoints.get(name)),
    [SwapperEffect.ADOPT_VIEWS]: () => generations.adoptViews(),
    [SwapperEffect.REPORT_SWAP]() {
      log(
        `Swapped ${describeModules({
          root,
          modules: batch.staleModules
        })} in ${elapsedMilliseconds(batch.startedAt)} ms`
      );
      const lingering = generations.describeLingering();
      if (lingering !== undefined) {
        log(lingering);
      }
    },
    [SwapperEffect.REPORT_STARTED]: () =>
      log(
        `Started ${generations.names().join(", ") || "no entrypoints"} in ${elapsedMilliseconds(batch.startedAt)} ms`
      ),
    [SwapperEffect.REPORT_RECONFIGURED]: () =>
      log(`Applied the changed configuration in ${elapsedMilliseconds(batch.startedAt)} ms`),
    [SwapperEffect.REPLACE_RUNNER]: () => replaceRunner()
  };

  function beginBatch(startedAt: number) {
    batch = {
      startedAt,
      staleModules: new Set(),
      entrypoints: new Map()
    };
  }

  /**
   * Takes edits in; resolves once they are applied.
   * @param ids - Empty when only the set of entrypoint files changed.
   */
  function record(ids: string[]) {
    apply({
      state,
      event: {
        type: SwapperEvent.EDIT,
        ids
      }
    });

    if (isFlushQueued || isClosed) {
      return queue;
    }

    isFlushQueued = true;
    return enqueue(() => {
      isFlushQueued = false;
      return flush();
    });
  }

  async function flush() {
    beginBatch(performance.now());
    const ids = [...state.edits].filter(([, status]) => status === EditStatus.PENDING).map(([id]) => id);
    const planning = await send({ type: SwapperEvent.FLUSH });
    const plan = answerOf({
      outcomes: planning,
      type: SwapperEffect.PLAN
    })?.result;
    if (!plan?.ok || !isPlan(plan.value)) {
      return;
    }

    const planned = await send({
      type: SwapperEvent.PLANNED,
      plan: plan.value
    });
    const started = answerOf({
      outcomes: planned,
      type: SwapperEffect.START_ALL
    })?.result;
    if (started === undefined) {
      return;
    }

    settle();
    await send({
      type: SwapperEvent.SETTLED,
      ids,
      isStarted: started.ok,
      hasStale: batch.staleModules.size > 0
    });
  }

  /**
   * Has the older versions still at work reach what runs now. What an entrypoint whose latest code failed goes on with
   * stays together: neither it nor a module it imports turns over until that entrypoint runs its latest code.
   */
  function settle() {
    const { evaluatedModules, settle: settleCalls } = runner();
    const held = modulesReachedFrom({
      evaluatedModules,
      files: failedNames(state).flatMap(name => generations.fileOf(name) ?? [])
    });
    settleCalls?.({ held });
    for (const { id, exports } of replaced.filter(({ id }) => !held.has(id))) {
      forwardExports({
        previous: exports,
        next: evaluatedModules.getModuleById(id)?.exports
      });
    }
    replaced = replaced.filter(({ id }) => held.has(id));
  }

  /**
   * Starts each entrypoint on its latest code.
   * @returns Every one of them now runs its latest
   * version; else the ones that do not
   */
  async function startAll(entrypoints: HostEntrypoint[]) {
    // What they register must be contributed first
    await beforeStart?.();

    const lost: string[] = [];
    for (const entrypoint of entrypoints) {
      const { name } = entrypoint;
      batch.entrypoints.set(name, entrypoint);
      const outcomes = await send({
        type: SwapperEvent.START,
        name
      });
      const loaded = answerOf({
        outcomes,
        type: SwapperEffect.IMPORT_ENTRY
      })?.result;
      const isLoaded = loaded?.ok ?? false;
      await send({
        type: isLoaded ? SwapperEvent.LOADED : SwapperEvent.LOAD_FAILED,
        name
      });

      if (!isLoaded) {
        lost.push(name);
      }
    }

    if (lost.length > 0) {
      return fail({
        kind: Reason.ACTIVATE_FAILED,
        message: `${lost.join(", ")} did not start`
      });
    }

    return ok({ names: entrypoints.map(({ name }) => name) });
  }

  // A broken edit, whether it fails to transform or to evaluate, leaves the running generation up
  /**
   * Imports an entrypoint and switches to what it exports.
   * @returns A throw of the import is the effect's
   * to log and keep
   */
  async function start(entrypoint: HostEntrypoint | undefined) {
    if (entrypoint === undefined) {
      return fail({
        kind: Reason.LOAD_FAILED,
        message: "The entrypoint is not known"
      });
    }

    const { name, file } = entrypoint;
    // What the module asks while it loads is already the next generation's
    const generation = clock.next();
    const exported = await runInScope({
      scope: name,
      task: () =>
        clock.run({
          tag: {
            scope: name,
            generation
          },
          task: () =>
            runner()
              .import(file)
              .catch((error: unknown) => {
                importErrors.set(name, describeError(error).split("\n")[0] ?? "");
                throw error;
              })
        })
    });
    return generations.switchTo({
      entrypoint,
      exported,
      generation
    });
  }

  /** Moves every entrypoint to a new runner; with a broken configuration the old one stays. */
  function reconfigure() {
    if (isClosed) {
      apply({
        state,
        event: {
          type: SwapperEvent.RECONFIGURE,
          isClosed
        }
      });
      return queue;
    }

    return enqueue(async () => {
      beginBatch(performance.now());
      const replacing = await send({
        type: SwapperEvent.RECONFIGURE,
        isClosed
      });
      if (
        !answerOf({
          outcomes: replacing,
          type: SwapperEffect.REPLACE_RUNNER
        })?.result.ok
      ) {
        return;
      }

      await send({
        type: SwapperEvent.RUNNER_REPLACED,
        discovered: discover().map(({ name }) => name)
      });
    });
  }

  /**
   * After contributions were added: runs again what registers into them, and what failed without them.
   * @param owners - The entrypoints whose registrations are to be made anew
   */
  function restart(owners: () => string[]) {
    return enqueue(async () => {
      beginBatch(performance.now());
      await send({
        type: SwapperEvent.RETRY,
        owners: owners(),
        discovered: discover().map(({ name }) => name)
      });
    });
  }

  /**
   * New bundles the host modules run, such as a language server: only what names one restarts. When nothing names
   * one, such as a path put together from parts, every entrypoint does.
   * @param files - Paths from the extension folder
   */
  function recordUsers(files: string[]) {
    const ids = modulesNaming({
      modules: runner().evaluatedModules.idToModuleMap.values(),
      files
    });
    if (ids.length === 0) {
      reconfigure();
      return;
    }

    void record(ids);
  }

  /**
   * Files of the extension's folder the host modules may read, such as an icon: what names one, or its folder, runs
   * again. A file nothing names is read as it is now, so nothing restarts for it.
   * @param files - Paths from the extension folder
   */
  function recordReaders(files: string[]) {
    const ids = modulesReading({
      modules: runner().evaluatedModules.idToModuleMap.values(),
      files
    });
    if (ids.length > 0) {
      void record(ids);
    }
  }

  return {
    record,
    recordUsers,
    recordReaders,
    reconfigure,
    restart,
    start() {
      return enqueue(async () => {
        beginBatch(performance.now());
        await send({
          type: SwapperEvent.BOOT,
          discovered: discover().map(({ name }) => name)
        });
      });
    },
    /** Takes no more edits, and resolves once the running swap is done, so closing never cuts one in half. */
    close() {
      isClosed = true;
      return queue;
    }
  };
}
