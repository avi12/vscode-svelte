// @ts-check
// Which command run opened what is on screen, so that the new code can be asked for it again.
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { createStore } = require("../../../swap/kernel.cjs");

/**
 * A run of a command.
 * @typedef {object} Run
 * @property {string} command  The command that ran
 * @property {unknown[]} args  What it ran with
 * @property {unknown} restoring  What a rerun puts back into what it opens
 * @property {object | undefined} restored  What got it
 */
/** @typedef {import("vscode").Disposable} Registration */
/** @typedef {(command: string, callback: (...args: unknown[]) => unknown, thisArg?: unknown) => Registration} Register */

/**
 * A command as the extension registered it.
 * @typedef {object} Registered
 * @property {string} command  Its id
 * @property {string | undefined} scope  The entrypoint that registered it
 * @property {(...args: unknown[]) => unknown} callback  What it runs
 * @property {unknown} thisArg  The `this` it runs with
 */

/**
 * @param {object} parts
 * @param {{ registerCommand?: Register } | undefined} parts.commands  The real `vscode.commands`
 * @param {import("../../generation.cjs").Generation} parts.generation
 * @param {import("../../../swap/kernel.cjs").Store} [parts.store]
 */
function createCommandRuns({ commands, generation, store = createStore() }) {
  const { running, callbacks } = store.state({
    name: "commandRuns",
    create: () => ({
      running: /** @type {AsyncLocalStorage<Run>} */ (new AsyncLocalStorage()),
      callbacks: /** @type {Map<string, Registered>} */ (new Map())
    })
  });

  /** @param {{ registered: Registered, run: Run }} parts */
  function perform({ registered: { scope, callback, thisArg }, run }) {
    return running.run(run, () => {
      function task() {
        return callback.apply(thisArg, run.args);
      }
      return scope === undefined
        ? task()
        : generation.run({
            scope,
            task
          });
    });
  }

  const invoke = store.delegating({
    name: "commandRuns.invoke",
    implementation: (/** @type {Registered} */ registered, /** @type {unknown[]} */ ...args) =>
      perform({
        registered,
        run: {
          command: registered.command,
          args,
          restoring: undefined,
          restored: undefined
        }
      })
  });

  /** @param {Parameters<Register>} parameters  VS Code's own parameters */
  function registerCommand(...[command, callback, thisArg]) {
    /** @type {Registered} */
    const registered = {
      command,
      scope: generation.currentScope(),
      callback,
      thisArg
    };
    const registration = commands?.registerCommand?.(command, invoke(registered));
    callbacks.set(command, registered);
    return generation.adopt(registration);
  }

  /**
   * Runs a command again, if the running code still registers it.
   * @param {{ origin: Run, restoring?: unknown }} parts
   * @returns {{ run: Run, result: unknown } | undefined}
   */
  function rerun({ origin, restoring }) {
    const registered = callbacks.get(origin.command);
    if (!registered) {
      return undefined;
    }

    /** @type {Run} */
    const run = {
      command: origin.command,
      args: origin.args,
      restoring,
      restored: undefined
    };
    return {
      run,
      result: perform({
        registered,
        run
      })
    };
  }

  /** @param {string} [scope]  The entrypoint whose commands are gone, or every one */
  function release(scope) {
    for (const [command, registered] of callbacks) {
      const isEnded = scope === undefined || registered.scope === scope;
      if (isEnded) {
        callbacks.delete(command);
      }
    }
  }

  return {
    registerCommand,
    current: () => running.getStore(),
    rerun,
    release
  };
}

/** @typedef {ReturnType<typeof createCommandRuns>} CommandRuns */

module.exports = { createCommandRuns };
