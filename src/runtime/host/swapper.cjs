// @ts-check
// Turns edits into new generations of the entrypoints they made stale, re-evaluating only those modules
"use strict";
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { describeError } = require("./log.cjs");
const { collectStaleModules } = require("./module-graph.cjs");

/** @typedef {import("vite/module-runner").ModuleRunner} ModuleRunner */
/** @typedef {import("vite/module-runner").EvaluatedModuleNode} EvaluatedModuleNode */
/** @typedef {import("./generations.cjs").Generations} Generations */
/** @typedef {import("../entrypoints/discover.cjs").HostEntrypoint} HostEntrypoint */
/** @typedef {import("./log.cjs").Log} Log */

/**
 * @typedef {object} SwapperParts
 * @property {() => ModuleRunner} runner The one that evaluates the host modules now.
 * @property {() => Promise<void>} replaceRunner Starts a runner with the configuration as it is now.
 * @property {Generations} generations What runs the entrypoints.
 * @property {<T>(parts: { scope: string, task: () => T }) => T} runInScope Attributes what a task registers to an entrypoint.
 * @property {Log} log Writes to the output channel.
 * @property {string} root The extension folder.
 * @property {() => HostEntrypoint[]} discover The entrypoints on disk now.
 */

/**
 * Re-evaluates edited modules one batch at a time: edits that arrive mid-swap wait for the next batch, so
 * nothing is invalidated while an import runs.
 * @param {SwapperParts} parts
 */
function createSwapper({ runner, replaceRunner, generations, runInScope, log, root, discover }) {
  /** @type {Set<string>} */
  const editedIds = new Set();
  /** What failed to load or activate, retried with the next edit. @type {Set<string>} */
  const failedNames = new Set();
  /** The edits behind those failures. @type {Set<string>} */
  const failedIds = new Set();
  let queue = Promise.resolve();
  let isFlushQueued = false;
  let isClosed = false;

  /** @param {() => Promise<void>} task */
  function enqueue(task) {
    queue = queue.then(task).catch(error => log(describeError(error)));
    return queue;
  }

  /** @param {string[]} ids Empty when only the set of entrypoint files changed. */
  function record(ids) {
    for (const id of ids) {
      editedIds.add(id);
    }

    if (isFlushQueued || isClosed) {
      return;
    }

    isFlushQueued = true;
    enqueue(() => {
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
    try {
      exported = await runInScope({
        scope: name,
        task: () => runner().import(file)
      });
    } catch (error) {
      log(`Kept the running version of ${name}: the edit failed to load\n${describeError(error)}`);
      return false;
    }

    return generations.switchTo({
      entrypoint,
      exported
    });
  }

  /** Moves every entrypoint to a new runner; with a broken configuration the old one stays. */
  function reconfigure() {
    if (isClosed) {
      return;
    }

    enqueue(async () => {
      const startedAt = performance.now();
      await replaceRunner();
      editedIds.clear();
      failedIds.clear();
      await startAll(discover());
      await generations.adoptViews();
      log(`Applied the changed configuration in ${elapsedMilliseconds(startedAt)} ms`);
    });
  }

  return {
    record,
    reconfigure,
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
 * @param {{ root: string, modules: Set<EvaluatedModuleNode> }} parts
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
