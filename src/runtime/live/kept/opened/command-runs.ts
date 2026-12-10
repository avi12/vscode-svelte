// Which command run opened what is on screen, so that the new code can be asked for it again.

import { AsyncLocalStorage } from "node:async_hooks";

import type { Disposable } from "vscode";

import type { Generation } from "#runtime/live/generation/generation.ts";
import { invoke as runInvocation } from "#runtime/live/operations/invocations.ts";
import { isThenable } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import type { Restoring } from "./interrupted.ts";
import type { Box } from "./shown.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    commandRuns: {
      running: AsyncLocalStorage<Run>;
      callbacks: Map<string, Registered>;
    };
  }
}

/** How a command is named as what started an operation. */
const COMMAND_ORIGIN = "command.";

/** A run of a command. */
export interface Run {
  /** The command that ran */
  command: string;
  /** What it ran with */
  args: unknown[];
  /** What a rerun puts back into what it opens */
  restoring: Restoring | undefined;
  /** What got it */
  restored: Box | undefined;
  /** What its questions were answered, in order */
  answers: Answer[];
  /** What a rerun answers them with */
  replay: Replay;
  /** Answers the caller of the run a rerun replaces */
  takeOver: ((result: unknown) => void) | undefined;
}
/** One question of a run, and what was answered. */
export interface Answer {
  signature: string;
  answer: unknown;
}
interface Replay {
  answers: Answer[];
  draft?: {
    signature: string;
    value: string;
  };
}
type Registration = Disposable;
/** VS Code's `registerCommand`. */
export type Register = (command: string, callback: (...args: unknown[]) => unknown, thisArg?: unknown) => Registration;

/** A command as the extension registered it. */
interface Registered {
  /** Its id */
  command: string;
  /** The entrypoint that registered it */
  scope: string | undefined;
  /** What it runs */
  callback: (...args: unknown[]) => unknown;
  /** The `this` it runs with */
  thisArg: unknown;
}

/** Notes which command run each thing came from, and runs commands again. */
export function createCommandRuns({
  commands,
  generation,
  store = createStore()
}: {
  /** The real `vscode.commands` */
  commands: { registerCommand?: Register } | undefined;
  generation: Generation;
  store?: Store;
}) {
  const { running, callbacks } = store.state({
    name: "commandRuns",
    create: () => ({
      running: new AsyncLocalStorage<Run>(),
      callbacks: new Map<string, Registered>()
    })
  });

  function perform({ registered: { scope, callback, thisArg }, run }: { registered: Registered; run: Run }) {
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
    implementation(registered: Registered, ...args: unknown[]) {
      const run: Run = {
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
      // A wait that a swap ends never settles, so the run that replaces this one answers the caller
      return isThenable(result)
        ? Promise.race([
            result,
            new Promise(resolve => {
              run.takeOver = resolve;
            })
          ])
        : result;
    }
  });

  /**
   * Registers a command whose runs are noted.
   * @param parameters - VS Code's own parameters
   */
  function registerCommand(...[command, callback, thisArg]: Parameters<Register>) {
    const registered: Registered = {
      command,
      scope: generation.currentScope(),
      callback,
      thisArg
    };
    const registration = commands?.registerCommand?.(command, invoke(registered));
    callbacks.set(command, registered);
    return generation.adopt(registration);
  }

  /** Runs a command again, if the running code still registers it. */
  function rerun({
    origin,
    restoring,
    replay = { answers: [] }
  }: {
    origin: Run;
    restoring?: Restoring;
    replay?: Replay;
  }) {
    const registered = callbacks.get(origin.command);
    if (!registered) {
      return undefined;
    }

    const run: Run = {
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

  /**
   * Forgets the commands of ended code.
   * @param scope - The entrypoint whose commands are gone, or every one
   */
  function release(scope?: string) {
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
    has: (command: string) => callbacks.has(command),
    release
  };
}

/** What `createCommandRuns` makes. */
export type CommandRuns = ReturnType<typeof createCommandRuns>;
