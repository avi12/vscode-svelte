// @ts-check
// Turns edits into new generations of the entrypoints they made stale, re-evaluating only those modules
"use strict";
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { describeError } = require("./log.cjs");
const { collectStaleModules } = require("./module-graph.cjs");
const { planSwap } = require("./changes/plan.cjs");
const { fail, ok, Reason } = require("./state/result.cjs");
const {
  adoptSwapperState,
  createSwapperState,
  EditStatus,
  EntryStatus,
  failedEdits,
  failedNames,
  moveEdit,
  moveEntry
} = require("./state/states.cjs");
const { modulesNaming, modulesReading } = require("./changes/named-files.cjs");

/** @typedef {import("./module-graph.cjs").HostModule} HostModule */
/**
 * What the swapper uses of either engine's runner.
 * @typedef {object} ModuleRunner
 * @property {import("./module-graph.cjs").HostModules & { invalidateModule(module: any): void }} evaluatedModules What it evaluated, to question and invalidate.
 * @property {(file: string) => Promise<unknown>} import Evaluates a module, or answers its instance.
 */
/** @typedef {import("./generations.cjs").Generations} Generations */
/** @typedef {import("../entrypoints/discover.cjs").HostEntrypoint} HostEntrypoint */
/** @typedef {import("./log.cjs").Log} Log */

/**
 * @typedef {object} SwapperParts
 * @property {() => ModuleRunner} runner The one that evaluates the host modules now.
 * @property {() => Promise<void>} replaceRunner Starts a runner with the configuration as it is now.
 * @property {Generations} generations What runs the entrypoints.
 * @property {import("../relay/generation-clock.cjs").GenerationClock} clock Tells the generations apart.
 * @property {<T>(parts: { scope: string, task: () => T }) => T} runInScope Attributes what a task registers to an entrypoint.
 * @property {Log} log Writes to the output channel.
 * @property {string} root The extension folder.
 * @property {() => HostEntrypoint[]} discover The entrypoints on disk now.
 * @property {() => Promise<unknown>} [beforeStart] Awaited before entrypoints start: their contributions must be there.
 * @property {SwapperState} [state] What an earlier session's left.
 */
/**
 * What a later session's swapper takes over: the tables, or the sets an earlier version of the runtime left.
 * @typedef {import("./state/states.cjs").SwapperState | import("./state/states.cjs").LegacySwapperState} SwapperState
 */

/**
 * Re-evaluates edited modules one batch at a time: edits that arrive mid-swap wait for the next batch, so
 * nothing is invalidated while an import runs.
 * @param {SwapperParts} parts
 */
function createSwapper({
  runner,
  replaceRunner,
  generations,
  clock,
  runInScope,
  log,
  root,
  discover,
  beforeStart,
  state: handed = createSwapperState()
}) {
  const state = adoptSwapperState(handed);
  // Rebuilt from what runs, so a new version of this module takes over a machine that is whole
  for (const name of generations.names()) {
    if (!state.entries.has(name)) {
      state.entries.set(name, EntryStatus.RUNNING);
    }
  }
  let queue = Promise.resolve();
  let isFlushQueued = false;
  let isClosed = false;

  /** @param {() => Promise<void>} task */
  function enqueue(task) {
    queue = queue.then(task).catch(error => log(describeError(error)));
    return queue;
  }

  /**
   * Takes edits in; resolves once they are applied.
   * @param {string[]} ids Empty when only the set of entrypoint files changed.
   */
  function record(ids) {
    for (const id of ids) {
      if (state.edits.get(id) !== EditStatus.PENDING) {
        moveEdit({
          state,
          id,
          to: EditStatus.PENDING
        });
      }
    }

    if (isFlushQueued || isClosed) {
      return queue;
    }

    isFlushQueued = true;
    return enqueue(() => {
      isFlushQueued = false;
      return flush();
    });
  }

  /** @param {{ name: string, to: import("./state/states.cjs").Status }} parts */
  function setStatus({ name, to }) {
    const moved = moveEntry({
      state,
      name,
      to
    });
    if (!moved.ok) {
      log(moved.error.message);
    }
  }

  /** @returns {string[]} The edits taken in since the last batch, now this batch's */
  function takePending() {
    const ids = [...state.edits].filter(([, status]) => status === EditStatus.PENDING).map(([id]) => id);
    for (const id of ids) {
      state.edits.delete(id);
    }

    return ids;
  }

  /** @param {string[]} names */
  async function stopRemoved(names) {
    for (const name of names) {
      await generations.stop(name);
      state.entries.delete(name);
      log(`Removed the entrypoint ${name}`);
    }
  }

  /** @param {{ name: string }[]} entrypoints What is about to start anew */
  function markStale(entrypoints) {
    for (const { name } of entrypoints) {
      if (state.entries.has(name) && state.entries.get(name) !== EntryStatus.STALE) {
        setStatus({
          name,
          to: EntryStatus.STALE
        });
      }
    }
  }

  /**
   * What a batch leaves of its edits: all of them applied clears every failure, else its own are held to retry.
   * @param {{ ids: string[], isStarted: boolean }} parts
   */
  function settleEdits({ ids, isStarted }) {
    if (isStarted) {
      for (const id of failedEdits(state)) {
        state.edits.delete(id);
      }
      return;
    }

    for (const id of ids) {
      state.edits.set(id, EditStatus.FAILED);
    }
  }

  async function flush() {
    const startedAt = performance.now();
    const ids = takePending();
    const { evaluatedModules } = runner();
    const staleModules = collectStaleModules({
      evaluatedModules,
      ids
    });
    const plan = planSwap({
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
    if (plan.kind !== "swap" || plan.isNoop) {
      return;
    }

    const invalidated = collectStaleModules({
      evaluatedModules,
      ids: plan.invalidate
    });
    for (const module of invalidated) {
      evaluatedModules.invalidateModule(module);
    }
    await stopRemoved(plan.stop);
    markStale(plan.start);
    const started = await startAll(plan.start);
    settleEdits({
      ids,
      isStarted: started.ok
    });

    await generations.adoptViews();
    const isSwap = staleModules.size > 0 && started.ok;
    if (isSwap) {
      log(
        `Swapped ${describeModules({
          root,
          modules: staleModules
        })} in ${elapsedMilliseconds(startedAt)} ms`
      );
    }
  }

  /**
   * @param {HostEntrypoint[]} entrypoints
   * @returns {Promise<import("./state/result.cjs").Result<{ names: string[] }>>} Every one of them now runs its latest
   *   version; else the ones that do not
   */
  async function startAll(entrypoints) {
    // What they register must be contributed first
    await beforeStart?.();
    /** @type {string[]} */
    const lost = [];
    for (const entrypoint of entrypoints) {
      setStatus({
        name: entrypoint.name,
        to: EntryStatus.LOADING
      });
      const started = await start(entrypoint);
      setStatus({
        name: entrypoint.name,
        to: started.ok ? EntryStatus.RUNNING : EntryStatus.FAILED
      });

      if (!started.ok) {
        lost.push(entrypoint.name);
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
   * @param {HostEntrypoint} entrypoint
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>}
   */
  async function start(entrypoint) {
    const { name, file } = entrypoint;
    let exported;
    // What the module asks while it loads is already the next generation's
    const generation = clock.next();
    try {
      exported = await runInScope({
        scope: name,
        task: () =>
          clock.run({
            tag: {
              scope: name,
              generation
            },
            task: () => runner().import(file)
          })
      });
    } catch (error) {
      log(`Kept the running version of ${name}: the edit failed to load\n${describeError(error)}`);
      return fail({
        kind: Reason.LOAD_FAILED,
        cause: error
      });
    }

    return generations.switchTo({
      entrypoint,
      exported,
      generation
    });
  }

  /** Moves every entrypoint to a new runner; with a broken configuration the old one stays. */
  function reconfigure() {
    if (isClosed) {
      state.isReconfigureNeeded = true;
      return queue;
    }

    state.isReconfigureNeeded = false;
    return enqueue(async () => {
      const startedAt = performance.now();
      await replaceRunner();
      state.edits.clear();
      await startAll(discover());
      await generations.adoptViews();
      log(`Applied the changed configuration in ${elapsedMilliseconds(startedAt)} ms`);
    });
  }

  /**
   * After contributions were added: runs again what registers into them, and what failed without them.
   * @param {() => string[]} owners  The entrypoints whose registrations are to be made anew
   */
  function restart(owners) {
    return enqueue(async () => {
      const names = new Set([...owners(), ...failedNames(state)]);
      if (names.size > 0) {
        await startAll(discover().filter(({ name }) => names.has(name)));
        await generations.adoptViews();
      }
    });
  }

  /**
   * New bundles the host modules run, such as a language server: only what names one restarts. When nothing names
   * one, such as a path put together from parts, every entrypoint does.
   * @param {string[]} files  Paths from the extension folder
   */
  function recordUsers(files) {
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
   * @param {string[]} files  Paths from the extension folder
   */
  function recordReaders(files) {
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
        const startedAt = performance.now();
        await startAll(discover());
        await generations.adoptViews();
        const names = generations.names().join(", ");
        log(`Started ${names || "no entrypoints"} in ${elapsedMilliseconds(startedAt)} ms`);
      });
    },
    /** Takes no more edits, and resolves once the running swap is done, so closing never cuts one in half. */
    close() {
      isClosed = true;
      return queue;
    }
  };
}

/**
 * E.g. `2 modules (lib/a.ts, lib/b.ts)`.
 * @param {{ root: string, modules: Set<HostModule> }} parts
 */
function describeModules({ root, modules }) {
  const files = [...modules].map(module => path.relative(root, module.file).split(path.sep).join("/")).sort();
  const noun = files.length === 1 ? "module" : "modules";
  return `${files.length} ${noun} (${files.join(", ")})`;
}

/** @param {number} startedAt */
function elapsedMilliseconds(startedAt) {
  return Math.round(performance.now() - startedAt);
}

module.exports = { createSwapper };
