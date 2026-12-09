// Test runs in progress. A running handler cannot take new code, so its run is cancelled and ended, and the same
// request goes to the new handler of the profile with that label and kind

import type { Generation } from "#runtime/live/generation.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

type Handler = (request: any, token: any) => unknown;
interface Profile {
  profile: unknown;
  handler: Handler;
  scope: string | undefined;
}
interface Running {
  /** Its profile's */
  key: string;
  /** The entrypoint whose profile runs it */
  scope: string | undefined;
  /** VS Code's `TestRunRequest` */
  request: any;
  /** VS Code's, which the user cancels */
  token: any;
  /** The test runs it created */
  runs: Set<{ end(): void }>;
  /** Cancels the token its handler has */
  cancel: () => void;
  /** Whether its handler was swapped out */
  isStale: boolean;
  /** Answers VS Code for the run that took over */
  finish: (result: unknown) => void;
}

/**
 *
 */
export function createTestRuns({
  vscode,
  generation,
  store = createStore()
}: {
  /** The real module */
  vscode: Record<string, any>;
  generation: Generation;
  store?: Store;
}) {
  const { profiles, running } = store.state({
    name: "testRuns",
    create: () => ({
      profiles: new Map() as Map<string, Profile>,
      running: new Set() as Set<Running>
    })
  });

  function start({ key, request, token }: { key: string; request: any; token: any }) {
    const profile = profiles.get(key) as Profile;
    const source = new vscode["CancellationTokenSource"]();
    token.onCancellationRequested(() => source.cancel());

    const replaced: PromiseWithResolvers<unknown> = Promise.withResolvers();

    const entry: Running = {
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
    implementation: (key: string, request: any, token: any) =>
      start({
        key,
        request,
        token
      })
  });

  return {
    /** What a test controller answers in place of VS Code's. */
    overridesFor(controller: any) {
      return {
        createRunProfile(...args: any[]) {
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
        createTestRun(...args: any[]) {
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
    /** @param scope - The entrypoint whose generation ended, or every one */
    release(scope?: string | undefined) {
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
    /** Once the new profiles exist: runs what was running again. */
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
