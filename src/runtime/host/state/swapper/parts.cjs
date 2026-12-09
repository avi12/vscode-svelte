// @ts-check
// What the swapper is built from
"use strict";

/**
 * What the swapper uses of either engine's runner.
 * @typedef {object} ModuleRunner
 * @property {import("../../module-graph.cjs").HostModules & { invalidateModule(module: any): void }} evaluatedModules What it evaluated, to question and invalidate.
 * @property {(file: string) => Promise<unknown>} import Evaluates a module, or answers its instance.
 */
/** @typedef {import("../../generations.cjs").Generations} Generations */
/** @typedef {import("../../../entrypoints/discover.cjs").HostEntrypoint} HostEntrypoint */
/** @typedef {import("../../log.cjs").Log} Log */

/**
 * @typedef {object} SwapperParts
 * @property {() => ModuleRunner} runner The one that evaluates the host modules now.
 * @property {() => Promise<void>} replaceRunner Starts a runner with the configuration as it is now.
 * @property {Generations} generations What runs the entrypoints.
 * @property {import("../../../relay/generation-clock.cjs").GenerationClock} clock Tells the generations apart.
 * @property {<T>(parts: { scope: string, task: () => T }) => T} runInScope Attributes what a task registers to an entrypoint.
 * @property {Log} log Writes to the output channel.
 * @property {string} root The extension folder.
 * @property {() => HostEntrypoint[]} discover The entrypoints on disk now.
 * @property {() => Promise<unknown>} [beforeStart] Awaited before entrypoints start: their contributions must be there.
 * @property {import("../states.cjs").SwapperState | import("../states.cjs").LegacySwapperState} [state] What an earlier session's left.
 */

module.exports = {};
