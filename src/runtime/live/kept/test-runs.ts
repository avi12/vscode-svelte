// Test runs in progress. A running handler cannot take new code, so its run is cancelled and ended, and the same
// request goes to the new handler of the profile with that label and kind

import type { CancellationToken, TestRunRequest } from "vscode";

import type { Generation } from "#runtime/live/generation/generation.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { callMember, isCancellationSourceClass } from "./api-guards.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    testRuns: {
      profiles: Map<string, Profile>;
      running: Set<Running>;
    };
  }
}

type Handler = (request: TestRunRequest, token: CancellationToken) => unknown;

const isRun = lazyGuard(z => z.custom<{ end(): void }>(value => typeof membersOf(value)["end"] === "function"));

const isRunRequestClass = lazyGuard(z =>
  z.custom<new (...args: unknown[]) => TestRunRequest>(value => typeof value === "function")
);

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
  request: TestRunRequest;
  /** VS Code's, which the user cancels */
  token: CancellationToken;
  /** The test runs it created */
  runs: Set<{ end(): void }>;
  /** Cancels the token its handler has */
  cancel: () => void;
  /** Whether its handler was swapped out */
  isStale: boolean;
  /** Answers VS Code for the run that took over */
  finish: (result: unknown) => void;
}

/** Tracks the running test runs, so a swap can run them again with the new handlers. */
export function createTestRuns({
  vscode,
  generation,
  store = createStore()
}: {
  /** The real module */
  vscode: object;
  generation: Generation;
  store?: Store;
}) {
  const { profiles, running } = store.state({
    name: "testRuns",
    create: () => ({
      profiles: new Map<string, Profile>(),
      running: new Set<Running>()
    })
  });

  function start({ key, request, token }: { key: string; request: TestRunRequest; token: CancellationToken }) {
    const profile = profiles.get(key);
    const tokenSourceClass = membersOf(vscode)["CancellationTokenSource"];
    const canStart = profile !== undefined && isCancellationSourceClass(tokenSourceClass);
    if (!canStart) {
      throw new TypeError(`No test run profile of ${key}`);
    }

    const { handler, scope } = profile;
    const source = new tokenSourceClass();
    token.onCancellationRequested(() => source.cancel());

    const replaced: PromiseWithResolvers<unknown> = Promise.withResolvers();

    const entry: Running = {
      key,
      scope,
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
          task: () => handler(request, source.token)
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
    implementation: (key: string, request: TestRunRequest, token: CancellationToken) =>
      start({
        key,
        request,
        token
      })
  });

  return {
    /** What a test controller answers in place of VS Code's. */
    overridesFor(controller: object) {
      return {
        createRunProfile(label: unknown, kind: unknown, handler: Handler, ...rest: unknown[]) {
          const key = JSON.stringify([membersOf(controller)["id"], label, kind]);
          const entry: Profile = {
            profile: undefined,
            handler,
            scope: generation.currentScope()
          };
          profiles.set(key, entry);
          const isCancellable = membersOf(vscode)["CancellationTokenSource"] !== undefined;
          const profile = callMember({
            target: controller,
            name: "createRunProfile",
            args: [label, kind, isCancellable ? handling(key) : handler, ...rest]
          });
          entry.profile = profile;
          return generation.adopt(profile);
        },
        createTestRun(...args: unknown[]) {
          const run = callMember({
            target: controller,
            name: "createTestRun",
            args
          });
          for (const entry of running) {
            const isItsRun = entry.request === args[0] && !entry.isStale;
            if (isItsRun) {
              if (isRun(run)) {
                entry.runs.add(run);
              }
            }
          }
          return run;
        }
      };
    },
    /**
     * Cancels and ends what the ended code was running.
     * @param scope - The entrypoint whose generation ended, or every one
     */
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
        const requestClass = membersOf(vscode)["TestRunRequest"];
        if (!isRunRequestClass(requestClass)) {
          throw new TypeError("This VS Code does not offer TestRunRequest");
        }

        entry.finish(
          start({
            key: entry.key,
            request: new requestClass(include, exclude, profile.profile, continuous),
            token: entry.token
          })
        );
      }
      return [];
    }
  };
}
