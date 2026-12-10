// The questions code awaits: `showQuickPick`, `showInputBox`, messages with buttons and dialogs. A suspended `await`
// cannot take new code, so the command that asked runs again, with what was answered before, and the old code's wait
// never settles. A pick or input box is closed and asked anew right after the swap; a message or dialog cannot be
// closed, so its command runs again once it is answered

import type { Generation } from "#runtime/live/generation/generation.ts";
import {
  callMember,
  isCancellationSourceClass,
  isCancellationToken,
  membersOf
} from "#runtime/live/kept/api-guards.ts";
import { isFunction, isObject } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import type { Run } from "./command-runs.ts";
import type { CommandRuns } from "./command-runs.ts";
import { buttonsOf, kindNamed, KINDS, matched, MESSAGE, MISSING } from "./questions.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    prompts: { pending: Set<Pending> };
  }
}

/** A question VS Code has not answered yet. */
interface Pending {
  /** What tells it apart */
  signature: string;
  /** The entrypoint that asked */
  scope: string | undefined;
  /** The command run that asked */
  run: Run | undefined;
  /** Whether the code that asked was swapped out */
  isStale: boolean;
  /** Whether nobody waits for it any more */
  isDropped: boolean;
  /** What was typed */
  draft: string | undefined;
  /** Closes it */
  cancel: (() => void) | undefined;
  /** Answers who waits */
  resolve: (answer: unknown) => void;
  /** Fails who waits */
  reject: (error: unknown) => void;
}

/** Asks again, after a swap, what the old code was still waiting for. */
export function createPrompts({
  vscode,
  commandRuns,
  generation,
  store = createStore()
}: {
  /** The real module */
  vscode: object;
  commandRuns: CommandRuns;
  generation: Generation;
  store?: Store;
}) {
  const { pending } = store.state({
    name: "prompts",
    create: () => ({ pending: new Set<Pending>() })
  });

  function answered({ prompt, answer }: { prompt: Pending; answer: unknown }) {
    pending.delete(prompt);

    if (prompt.isDropped) {
      return;
    }

    const { run, signature } = prompt;
    const isReplayed = prompt.isStale && run !== undefined && answer !== undefined && commandRuns.has(run.command);
    if (isReplayed) {
      commandRuns.rerun({
        origin: run,
        replay: {
          answers: [
            ...run.answers,
            {
              signature,
              answer
            }
          ]
        }
      });
      return;
    }

    run?.answers.push({
      signature,
      answer
    });
    prompt.resolve(answer);
  }

  const settling = store.delegating({
    name: "prompts.answered",
    implementation: (prompt: Pending, answer: unknown) =>
      answered({
        prompt,
        answer
      })
  });
  const failing = store.delegating({
    name: "prompts.failed",
    implementation(prompt: Pending, error: unknown) {
      pending.delete(prompt);

      if (!prompt.isDropped) {
        prompt.reject(error);
      }
    }
  });

  /** The arguments with a token of our own, and with what was typed noted and put back. */
  function prepared({
    name,
    args,
    prompt,
    draft
  }: {
    name: string;
    args: unknown[];
    prompt: Pending;
    draft: string | undefined;
  }) {
    const { tokenAt } = kindNamed(name);
    const tokenSourceClass = membersOf(vscode)["CancellationTokenSource"];
    const isCancellable = tokenAt !== undefined && isCancellationSourceClass(tokenSourceClass);
    if (!isCancellable) {
      return args;
    }

    const source = new tokenSourceClass();
    function cancel() {
      source.cancel();
    }
    prompt.cancel = cancel;
    const given = [...args];
    const token = given[tokenAt];
    if (isCancellationToken(token)) {
      token.onCancellationRequested(cancel);
    }

    given[tokenAt] = source.token;

    if (name === "showInputBox") {
      const [first] = given;
      const options = isObject(first) ? first : {};
      given[0] = {
        ...options,
        ...(draft !== undefined && {
          value: draft,
          valueSelection: undefined
        }),
        validateInput(value: string) {
          prompt.draft = value;
          const validate = options["validateInput"];
          return isFunction(validate) ? validate.apply(options, [value]) : undefined;
        }
      };
    }

    return given;
  }

  function ask({ name, args }: { name: string; args: unknown[] }) {
    const kind = kindNamed(name);
    const window = membersOf(vscode)["window"];
    const isNotice = kind === MESSAGE && buttonsOf(args).length === 0;
    if (isNotice) {
      return callMember({
        target: window,
        name,
        args
      });
    }

    const run = commandRuns.current();
    const scope = generation.currentScope();
    const signature = JSON.stringify([name, scope, kind.tell(args)]);
    const [next] = run?.replay.answers ?? [];
    if (next?.signature === signature) {
      const answer = matched({
        answer: next.answer,
        offered: kind.offered?.(args)
      });
      if (answer !== MISSING) {
        run?.replay.answers.shift();
        run?.answers.push(next);
        return Promise.resolve(answer);
      }
    }

    const left = [...pending].find(each => each.isStale && !each.isDropped && each.signature === signature);
    return new Promise((resolve, reject) => {
      // One that cannot be closed is still on screen: the new code takes over its wait
      const isTakenOver = left !== undefined && left.cancel === undefined;
      if (isTakenOver) {
        Object.assign(left, {
          run,
          scope,
          isStale: false,
          resolve,
          reject
        });
        return;
      }

      if (left) {
        left.isDropped = true;
        left.cancel?.();
      }

      const prompt: Pending = {
        signature,
        scope,
        run,
        isStale: false,
        isDropped: false,
        draft: undefined,
        cancel: undefined,
        resolve,
        reject
      };
      const draft = run?.replay.draft?.signature === signature ? run.replay.draft.value : left?.draft;
      const given = prepared({
        name,
        args,
        prompt,
        draft
      });
      pending.add(prompt);
      const asked = callMember({
        target: window,
        name,
        args: given
      });
      Promise.resolve(asked).then(settling(prompt), failing(prompt));
    });
  }

  return {
    functions: Object.fromEntries(
      Object.keys(KINDS).map(name => [
        name,
        (...args: unknown[]) =>
          ask({
            name,
            args
          })
      ])
    ),
    /**
     * Marks the questions of ended code as stale.
     * @param scope - The entrypoint whose generation ended, or every one
     */
    release(scope?: string | undefined) {
      for (const prompt of pending) {
        const isEnded = scope === undefined || prompt.scope === scope;
        if (isEnded) {
          prompt.isStale = true;
        }
      }
    },
    /** Once the new commands are registered: asks anew what can be closed. */
    reopen() {
      const errors: unknown[] = [];
      for (const prompt of Array.from(pending)) {
        const { run, cancel, draft, signature } = prompt;
        const isReopened =
          prompt.isStale && !prompt.isDropped && cancel && run !== undefined && commandRuns.has(run.command);
        if (!isReopened) {
          continue;
        }

        prompt.isDropped = true;
        cancel();
        try {
          commandRuns.rerun({
            origin: run,
            replay: {
              answers: [...run.answers],
              ...(draft !== undefined && {
                draft: {
                  signature,
                  value: draft
                }
              })
            }
          });
        } catch (error) {
          errors.push(error);
        }
      }
      return errors;
    },
    dropAll() {
      for (const prompt of pending) {
        prompt.isDropped = true;
        prompt.cancel?.();
      }
      pending.clear();
      return [];
    }
  };
}
