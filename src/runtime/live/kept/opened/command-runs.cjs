// @ts-check
// Which command run opened what is on screen, so that the new code can be asked for it again.
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");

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
 * @param {object} parts
 * @param {{ registerCommand?: Register } | undefined} parts.commands  The real `vscode.commands`
 * @param {import("../../generation.cjs").Generation} parts.generation
 */
function createCommandRuns({ commands, generation }) {
  /** @type {AsyncLocalStorage<Run>} */
  const running = new AsyncLocalStorage();
  /** @type {Map<string, { scope: string | undefined, perform: (run: Run) => unknown }>} */
  const callbacks = new Map();

  /** @param {Parameters<Register>} registered  VS Code's own parameters */
  function registerCommand(...[command, callback, thisArg]) {
    const scope = generation.currentScope();
    /** @param {Run} run */
    function perform(run) {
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
    const registration = commands?.registerCommand?.(command, (...args) =>
      perform({
        command,
        args,
        restoring: undefined,
        restored: undefined
      })
    );
    callbacks.set(command, {
      scope,
      perform
    });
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
      result: registered.perform(run)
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
