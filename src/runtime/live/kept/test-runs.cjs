// @ts-check
// Test runs in progress. A running handler cannot take new code, so its run is cancelled and ended, and the same
// request goes to the new handler of the profile with that label and kind
"use strict";
const { createStore } = require("../../swap/kernel.cjs");

/** @typedef {(request: any, token: any) => unknown} Handler */
/** @typedef {{ profile: unknown, handler: Handler, scope: string | undefined }} Profile */
/**
 * @typedef {object} Running
 * @property {string} key  Its profile's
 * @property {string | undefined} scope  The entrypoint whose profile runs it
 * @property {any} request  VS Code's `TestRunRequest`
 * @property {any} token  VS Code's, which the user cancels
 * @property {Set<{ end(): void }>} runs  The test runs it created
 * @property {() => void} cancel  Cancels the token its handler has
 * @property {boolean} isStale  Whether its handler was swapped out
 * @property {(result: unknown) => void} finish  Answers VS Code for the run that took over
 */

/**
 * @param {object} parts
 * @param {Record<string, any>} parts.vscode  The real module
 * @param {import("../generation.cjs").Generation} parts.generation
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 */
function createTestRuns({ vscode, generation, store = createStore() }) {
  const { profiles, running } = store.state({
    name: "testRuns",
    create: () => ({
      profiles: /** @type {Map<string, Profile>} */ (new Map()),
      running: /** @type {Set<Running>} */ (new Set())
    })
  });

  /** @param {{ key: string, request: any, token: any }} parts */
  function start({ key, request, token }) {
    const profile = /** @type {Profile} */ (profiles.get(key));
    const source = new vscode["CancellationTokenSource"]();
    token.onCancellationRequested(() => source.cancel());
    /** @type {PromiseWithResolvers<unknown>} */
    const replaced = Promise.withResolvers();
    /** @type {Running} */
    const entry = {
      key,
      scope: profile.scope,
      request,
      token,
      runs: new Set(),
      cancel: () => source.cancel(),
      isStale: false,
      finish: replaced.resolve
    };
    running.add(entry);

    async function run() {
      try {
        const result = await generation.run({
          scope: entry.scope,
          task: () => profile.handler(request, source.token)
        });
        return entry.isStale ? await replaced.promise : result;
      } catch (error) {
        return entry.isStale ? replaced.promise : Promise.reject(error);
      } finally {
        if (!entry.isStale) {
          running.delete(entry);
        }
      }
    }

    return Promise.race([run(), replaced.promise]);
  }

  const handling = store.delegating({
    name: "testRuns.handler",
    implementation: (/** @type {string} */ key, /** @type {any} */ request, /** @type {any} */ token) =>
      start({
        key,
        request,
        token
      })
  });

  return {
    /** What a test controller answers in place of VS Code's. @param {any} controller */
    overridesFor(controller) {
      return {
        createRunProfile(/** @type {any[]} */ ...args) {
          const [label, kind, handler, ...rest] = args;
          const key = JSON.stringify([controller.id, label, kind]);
          const entry = {
            profile: undefined,
            handler,
            scope: generation.currentScope()
          };
          profiles.set(key, entry);
          const isCancellable = vscode["CancellationTokenSource"] !== undefined;
          const profile = controller.createRunProfile(label, kind, isCancellable ? handling(key) : handler, ...rest);
          Object.assign(entry, { profile });
          return generation.adopt(profile);
        },
        createTestRun(/** @type {any[]} */ ...args) {
          const run = controller.createTestRun(...args);
          for (const entry of running) {
            const isItsRun = entry.request === args[0] && !entry.isStale;
            if (isItsRun) {
              entry.runs.add(run);
            }
          }
          return run;
        }
      };
    },
    /** @param {string} [scope]  The entrypoint whose generation ended, or every one */
    release(/** @type {string | undefined} */ scope) {
      for (const [key, profile] of profiles) {
        const isGone = scope === undefined || profile.scope === scope;
        if (isGone) {
          profiles.delete(key);
        }
      }
      for (const entry of running) {
        const isEnded = (scope === undefined || entry.scope === scope) && !entry.isStale;
        if (!isEnded) {
          continue;
        }

        entry.isStale = true;
        entry.cancel();
        for (const run of entry.runs) {
          run.end();
        }
      }
    },
    /** Once the new profiles exist: runs what was running again. @returns {unknown[]} */
    rerun() {
      for (const entry of [...running].filter(each => each.isStale)) {
        running.delete(entry);
        const profile = profiles.get(entry.key);
        const isOver = !profile || entry.token.isCancellationRequested;
        if (isOver) {
          entry.finish(undefined);
          continue;
        }

        const { include, exclude, continuous } = entry.request;
        entry.finish(
          start({
            key: entry.key,
            request: new vscode["TestRunRequest"](include, exclude, profile.profile, continuous),
            token: entry.token
          })
        );
      }
      return [];
    }
  };
}

module.exports = { createTestRuns };
