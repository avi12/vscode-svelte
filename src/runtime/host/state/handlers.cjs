// @ts-check
// What each effect of a generation's life does against VS Code: the one place the effects meet the live API
"use strict";
const { logDisposeErrors } = require("../log.cjs");
const { Effect } = require("./generation-step.cjs");
const { disposeSubscriptions } = require("./teardown.cjs");

/**
 * @param {object} parts
 * @param {import("./generation-types.cjs").LiveGenerations} parts.live
 * @param {import("../log.cjs").Log} parts.log
 * @param {(definition: import("./generation-types.cjs").Running["definition"]) => unknown} parts.deactivate Runs `deactivate`.
 * @param {(parts: { name: string }) => void} parts.retire Hands what the entrypoint aborts to the next generation.
 * @param {() => void} parts.publish Publishes the combined `exports` of what runs.
 * @param {() => void} parts.reportManifest Says what the manifest lacks.
 * @returns {(parts: { entry: import("./generation-types.cjs").Running, name: string }) => import("./shell.cjs").Handlers}
 *   The handlers for one entrypoint
 */
function createHandlers({ live, log, deactivate, retire, publish, reportManifest }) {
  return ({ entry, name }) => ({
    [Effect.DEACTIVATE]: () =>
      live.runInScope({
        scope: name,
        task: () => deactivate(entry.definition)
      }),
    [Effect.DISPOSE_SUBSCRIPTIONS]: () =>
      disposeSubscriptions({
        subscriptions: entry.subscriptions,
        log
      }),
    [Effect.DISPOSE_REGISTRATIONS]: () =>
      logDisposeErrors({
        errors: live.disposeGeneration(name),
        log
      }),
    [Effect.RELEASE_HANDLES]: () =>
      live.handles?.release({
        scope: name,
        generation: entry.generation
      }),
    [Effect.LOG]: ({ message }) => log(String(message)),
    [Effect.RETIRE_CLOCK]: () => retire({ name }),
    [Effect.PUBLISH]: () => publish(),
    [Effect.REPORT_MANIFEST]: () => reportManifest()
  });
}

module.exports = { createHandlers };
