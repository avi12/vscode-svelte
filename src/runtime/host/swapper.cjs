// @ts-check
// Turns edits into new generations of the entrypoints they made stale, re-evaluating only those modules
"use strict";
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { describeError } = require("./log.cjs");
const { collectStaleModules } = require("./module-graph.cjs");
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
 * What a later session's swapper takes over.
 * @typedef {object} SwapperState
 * @property {Set<string>} editedIds The edits not applied yet.
 * @property {Set<string>} failedNames What failed to load or activate, retried with the next edit.
 * @property {Set<string>} failedIds The edits behind those failures.
 * @property {boolean} isReconfigureNeeded Whether the configuration changed with no swapper left to apply it.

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
  state = {
    editedIds: new Set(),
    failedNames: new Set(),
    failedIds: new Set(),
    isReconfigureNeeded: false
  }
}) {
  const { editedIds, failedNames, failedIds } = state;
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
      editedIds.add(id);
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

  async function flush() {
    const startedAt = performance.now();
    const ids = [...editedIds];
    editedIds.clear();
    const { evaluatedModules } = runner();
    const staleModules = collectStaleModules({
      evaluatedModules,
      ids
    });
    const staleFiles = new Set([...staleModules].map(module => path.resolve(module.file)));
    const entrypoints = discover();
    const removed = generations.names().filter(name => !entrypoints.some(entrypoint => entrypoint.name === name));
    // A failed one is retried with an edit, not just because another file came or went
    const affected = entrypoints.filter(({ name, file }) =>
      failedNames.has(name) ? ids.length > 0 : staleFiles.has(file) || generations.fileOf(name) !== file
    );
    const isUntouched = staleModules.size === 0 && removed.length === 0 && affected.length === 0;
    if (isUntouched) {
      return;
    }

    const invalidated = collectStaleModules({
      evaluatedModules,
      ids: [...ids, ...failedIds]
    });
    for (const module of invalidated) {
      evaluatedModules.invalidateModule(module);
    }
    for (const name of removed) {
      await generations.stop(name);
      failedNames.delete(name);
      log(`Removed the entrypoint ${name}`);
    }

    const isEveryOneRunning = await startAll(affected);
    if (isEveryOneRunning) {
      failedIds.clear();
    } else {
      for (const id of ids) {
        failedIds.add(id);
      }
    }

    await generations.adoptViews();
    const isSwap = staleModules.size > 0 && isEveryOneRunning;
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
   * @returns {Promise<boolean>} whether every one of them now runs its latest version
   */
  async function startAll(entrypoints) {
    // What they register must be contributed first
    await beforeStart?.();
    let isEveryOneRunning = true;
    for (const entrypoint of entrypoints) {
      if (await start(entrypoint)) {
        failedNames.delete(entrypoint.name);
      } else {
        failedNames.add(entrypoint.name);
        isEveryOneRunning = false;
      }
    }
    return isEveryOneRunning;
  }

  // A broken edit, whether it fails to transform or to evaluate, leaves the running generation up
  /** @param {HostEntrypoint} entrypoint */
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
      return false;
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
      editedIds.clear();
      failedIds.clear();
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
      const names = new Set([...owners(), ...failedNames]);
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
