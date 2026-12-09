// @ts-check
// Which command run opened what is on screen, so that the new code can be asked for it again.
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { invoke: runInvocation } = require("../../invocations.cjs");

/** How a command is named as what started an operation. */
const COMMAND_ORIGIN = "command.";
const { createStore } = require("../../../swap/kernel.cjs");

/**
 * A run of a command.
 * @typedef {object} Run
 * @property {string} command  The command that ran
 * @property {unknown[]} args  What it ran with
 * @property {unknown} restoring  What a rerun puts back into what it opens
 * @property {object | undefined} restored  What got it
 * @property {Answer[]} answers  What its questions were answered, in order
 * @property {Replay} replay  What a rerun answers them with
 * @property {((result: unknown) => void) | undefined} takeOver  Answers the caller of the run a rerun replaces
 */
/** @typedef {{ signature: string, answer: unknown }} Answer */
/** @typedef {{ answers: Answer[], draft?: { signature: string, value: string } }} Replay */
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
      // A command is an invocation: what it starts while pending stays over a swap
      function task() {
        return runInvocation({
          label: `${COMMAND_ORIGIN}${run.command}`,
          scope,
          task: () => callback.apply(thisArg, run.args)
        });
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
    implementation(/** @type {Registered} */ registered, /** @type {unknown[]} */ ...args) {
      /** @type {Run} */
      const run = {
        command: registered.command,
        args,
        restoring: undefined,
        restored: undefined,
        answers: [],
        replay: {
          answers: []
        },
        takeOver: undefined
      };
      const result = perform({
        registered,
        run
      });
      const isAwaited = typeof Object(result).then === "function";
      // A wait that a swap ends never settles, so the run that replaces this one answers the caller
      return isAwaited
        ? Promise.race([
            result,
            new Promise(resolve => {
              run.takeOver = resolve;
            })
          ])
        : result;
    }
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
   * @param {{ origin: Run, restoring?: unknown, replay?: Replay }} parts
   * @returns {{ run: Run, result: unknown } | undefined}
   */
  function rerun({ origin, restoring, replay = { answers: [] } }) {
    const registered = callbacks.get(origin.command);
    if (!registered) {
      return undefined;
    }

    /** @type {Run} */
    const run = {
      command: origin.command,
      args: origin.args,
      restoring,
      restored: undefined,
      answers: [],
      replay,
      takeOver: origin.takeOver
    };
    const result = perform({
      registered,
      run
    });
    const { takeOver } = origin;
    if (takeOver) {
      // Once it settles: a run replaced in its turn never does, and must not hold the caller
      Promise.resolve(result).then(takeOver, error => takeOver(Promise.reject(error)));
    }

    return {
      run,
      result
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
    has: (/** @type {string} */ command) => callbacks.has(command),
    release
  };
}

/** @typedef {ReturnType<typeof createCommandRuns>} CommandRuns */

module.exports = { createCommandRuns };
