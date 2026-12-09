// The questions code awaits: `showQuickPick`, `showInputBox`, messages with buttons and dialogs. A suspended `await`
// cannot take new code, so the command that asked runs again, with what was answered before, and the old code's wait
// never settles. A pick or input box is closed and asked anew right after the swap; a message or dialog cannot be
// closed, so its command runs again once it is answered

import type { Generation } from "#runtime/live/generation.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import type { Run } from "./command-runs.ts";
import type { CommandRuns } from "./command-runs.ts";

/** What a message shows after its text: options, then buttons. */
const MESSAGE_EXTRAS = 1;
/** Not among what the new code offers. */
const MISSING = Symbol("missing");

/** @param item - An item, button or string as the user tells them apart */
function nameOf(item: unknown) {
  return typeof item === "string" ? item : (Object(item).label ?? Object(item).title);
}

function buttonsOf(args: any[]) {
  const rest = args.slice(MESSAGE_EXTRAS);
  const [options] = rest;
  const isOptions = typeof options === "object" && options !== null && !("title" in options);
  return isOptions ? rest.slice(1) : rest;
}

interface Kind {
  /** Which argument cancels it; without one it cannot be closed */
  tokenAt?: number;
  /** What makes two questions the same */
  tell: (args: any[]) => unknown[];
  /** What an answer is one of */
  offered?: (args: any[]) => unknown;
}

const MESSAGE: Kind = {
  tell: args => [args[0], buttonsOf(args).map(nameOf)],
  offered: buttonsOf
};

const KINDS: Readonly<Record<string, Kind>> = {
  showQuickPick: {
    tokenAt: 2,
    tell: ([, options]) => [options?.title, options?.placeHolder, options?.canPickMany],
    offered: ([items]) => items
  },
  showInputBox: {
    tokenAt: 1,
    tell: ([options]) => [options?.title, options?.prompt, options?.placeHolder, options?.password]
  },
  showInformationMessage: MESSAGE,
  showWarningMessage: MESSAGE,
  showErrorMessage: MESSAGE,
  showOpenDialog: {
    tell: ([options]) => [options?.title, options?.openLabel]
  },
  showSaveDialog: {
    tell: ([options]) => [options?.title, options?.saveLabel]
  },
  showWorkspaceFolderPick: {
    tell: ([options]) => [options?.placeHolder]
  }
};

/** The answer as the new code offers it, so that it can compare by identity. */
function matched({ answer, offered }: { answer: unknown; offered: unknown }): unknown {
  const isAsItIs = !Array.isArray(offered) || answer === undefined;
  if (isAsItIs) {
    return answer;
  }

  if (Array.isArray(answer)) {
    const all = answer.map(one =>
      matched({
        answer: one,
        offered
      })
    );
    return all.includes(MISSING) ? MISSING : all;
  }

  const found = offered.find(item => nameOf(item) === nameOf(answer));
  return found === undefined ? MISSING : found;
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

/**
 *
 */
export function createPrompts({
  vscode,
  commandRuns,
  generation,
  store = createStore()
}: {
  /** The real module */
  vscode: Record<string, any>;
  commandRuns: CommandRuns;
  generation: Generation;
  store?: Store;
}) {
  const { pending } = store.state({
    name: "prompts",
    create: () => ({ pending: new Set() as Set<Pending> })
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
    args: any[];
    prompt: Pending;
    draft: string | undefined;
  }) {
    const { tokenAt } = KINDS[name] as Kind;
    const isCancellable = tokenAt !== undefined && vscode["CancellationTokenSource"] !== undefined;
    if (!isCancellable) {
      return args;
    }

    const source = new vscode["CancellationTokenSource"]();
    prompt.cancel = () => source.cancel();
    const given = [...args];
    given[tokenAt]?.onCancellationRequested(prompt.cancel);
    given[tokenAt] = source.token;

    if (name === "showInputBox") {
      const options = given[0] ?? {};
      given[0] = {
        ...options,
        ...(draft !== undefined && {
          value: draft,
          valueSelection: undefined
        }),
        validateInput(value: string) {
          prompt.draft = value;
          return options.validateInput?.(value);
        }
      };
    }

    return given;
  }

  function ask({ name, args }: { name: string; args: any[] }) {
    const kind = KINDS[name] as Kind;
    const { window } = vscode;
    const isNotice = kind === MESSAGE && buttonsOf(args).length === 0;
    if (isNotice) {
      return window[name](...args);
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
      Promise.resolve(window[name](...given)).then(settling(prompt), failing(prompt));
    });
  }

  return {
    functions: Object.fromEntries(
      Object.keys(KINDS).map(name => [
        name,
        (...args: any[]) =>
          ask({
            name,
            args
          })
      ])
    ),
    /** @param scope - The entrypoint whose generation ended, or every one */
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
