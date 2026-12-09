// @ts-check
// The types the generations share: what they use of VS Code, and what they hold of each running entrypoint
"use strict";

/** @typedef {import("../../../entrypoint/define.ts").Entrypoint} Entrypoint */
/**
 * What the loader uses of VS Code's extension context; an entrypoint gets the whole context VS Code passed.
 * @typedef {Pick<import("vscode").ExtensionContext, "subscriptions"> & { workspaceState?: import("vscode").Memento }} ExtensionContext
 */
/**
 * What a generation needs of the live API.
 * @typedef {object} LiveGenerations
 * @property {any} api The live `vscode` module.
 * @property {any} [extensions] VS Code's own `extensions`.
 * @property {(parts: { context: ExtensionContext, subscriptions: ExtensionContext["subscriptions"] }) => ExtensionContext} wrapContext The context with its event subscriptions tracked, and its own `subscriptions`.
 * @property {<T>(parts: { scope: string, task: () => T }) => T} runInScope Runs `task`, attributing what it registers to the entrypoint `scope`.
 * @property {(scope: string) => unknown[]} disposeGeneration Disposes what the entrypoint registered; returns what that threw.
 * @property {() => void} [beginSwap] A running generation is about to give way to the next.
 * @property {Pick<import("../../live/handles/registry.cjs").Handles, "release" | "releaseFile"> & { endOperation?: (operation: import("./operation-step.cjs").OperationInfo) => void }} [handles] Ends what no
 *   `subscriptions` holds.
 * @property {() => Promise<unknown[]>} adoptViews Moves the open views and editors to the new providers; returns the failures.
 */
/**
 * One running entrypoint.
 * @typedef {object} Running
 * @property {string} file Its entry module.
 * @property {number} generation Which one it is.
 * @property {unknown} exported Its module's exports.
 * @property {Entrypoint | undefined} definition What it exports by default, once validated.
 * @property {ExtensionContext["subscriptions"]} subscriptions Its own `context.subscriptions`.
 * @property {import("./states.cjs").Phase | undefined} [phase] Where it is in its life; one an earlier version of the runtime
 *   started is given `running` when taken over.
 * @property {unknown} returned What its `activate` returned.
 * @property {import("./operation-step.cjs").OperationInfo[] | undefined} [operations] Its operations that have not settled.
 * @property {boolean | undefined} [isDeactivateDeferred] Whether its `deactivate` waits for the last operation to settle.
 */

/**
 * What a later session's generations take over.
 * @typedef {object} GenerationsState
 * @property {Map<string, Running>} running The entrypoints, by name.
 * @property {Set<string>} reported What was said about the manifest already, so an unchanged problem is said once.
 */

module.exports = {};
