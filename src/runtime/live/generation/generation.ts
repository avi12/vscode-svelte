// What each entrypoint created in its running generation, and the wrappers that record it.

import { AsyncLocalStorage } from "node:async_hooks";

import { invoke } from "#runtime/live/operations/invocations.ts";
import { isFunction } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";
import { isStandInFor } from "#runtime/swap/stand-in.ts";

import { disposeAll, isDisposable } from "./disposables.ts";
import type { Disposable } from "./disposables.ts";
import { createForward, isEventSource } from "./forward.ts";
import type { Forwarded } from "./forward.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    generation: {
      /** Everything created, oldest first, with the entrypoint it belongs to. */
      created: {
        scope: string | undefined;
        value: Disposable;
      }[];
      /** The entrypoint whose code is running; it follows its promises and timers. */
      storage: AsyncLocalStorage<string | undefined>;
      /** Wrappers by the real object they forward to, so each keeps one identity. */
      wrappers: WeakMap<
        object,
        {
          record: Wrapped;
          proxy: object;
        }
      >;
    };
  }
}

/** What `createGeneration` makes. */
export type Generation = ReturnType<typeof createGeneration>;

/** A wrapper's record, with one caller per real function so a wrapped function keeps one identity too. */
type Wrapped = Forwarded & { callers: WeakMap<Method, Method> };

type Method = (...args: unknown[]) => unknown;

/** Records what each entrypoint creates, so a generation can be disposed as a whole. */
export function createGeneration({
  ownerOf = () => undefined,
  store = createStore()
}: {
  /** The entrypoint the running code serves, asked outside any scope */
  ownerOf?: () => string | undefined;
  store?: Store;
} = {}) {
  const state = store.state({
    name: "generation",
    create() {
      /** Everything created, oldest first, with the entrypoint it belongs to. */
      const created: {
        scope: string | undefined;
        value: Disposable;
      }[] = [];
      return {
        created,
        /** The entrypoint whose code is running; it follows its promises and timers. */
        storage: new AsyncLocalStorage<string | undefined>(),
        /** Wrappers by the real object they forward to, so each keeps one identity. */
        wrappers: new WeakMap<
          object,
          {
            record: Wrapped;
            proxy: object;
          }
        >()
      };
    }
  });
  const forward = createForward(store);
  const { storage, wrappers } = state;

  function currentScope() {
    return storage.getStore() ?? ownerOf();
  }

  /** Runs `task` as the entrypoint `scope`'s code. */
  function run<T>({ scope, task }: { scope: string | undefined; task: () => T }) {
    return storage.run(scope, task);
  }

  function track<T>(value: T) {
    if (isDisposable(value)) {
      state.created.push({
        scope: currentScope(),
        value
      });
    }

    return value;
  }

  /**
   * What a call through a wrapper answers: a disposable is recorded, and an object that only carries events, such as
   * `notebooks.createRendererMessaging`'s, is wrapped so its subscriptions are recorded.
   */
  function adoptResult<Result>(result: Result) {
    if (isDisposable(result)) {
      return track(result);
    }

    return isEventSource(result) ? wrap<Result & object>({ real: result }) : result;
  }

  /**
   * The arguments of an API call, each callback among them running as the calling entrypoint's code when VS Code
   * calls it later, so what it registers is that entrypoint's too.
   */
  function scoped(args: unknown[]) {
    if (!args.some(argument => isFunction(argument))) {
      return args;
    }

    const scope = currentScope();
    if (scope === undefined) {
      return args;
    }

    return args.map(argument =>
      isFunction(argument)
        ? bind({
            scope,
            callback: argument
          })
        : argument
    );
  }

  const bind = store.delegating({
    name: "generation.bound",
    implementation(this: unknown, { scope, callback }: { scope: string; callback: Method }, ...args: unknown[]) {
      // Each call VS Code makes into the extension is an invocation, which what it starts while pending is tied to
      return storage.run(scope, () =>
        invoke({
          label: callback.name,
          scope,
          task: () => callback.apply(this, args)
        })
      );
    }
  });

  const callerFor = store.delegating({
    name: "generation.call",
    implementation: ({ real, method }: { real: object; method: Method }, ...args: unknown[]) =>
      adoptResult(method.apply(real, scoped(args)))
  });

  const answerFor = store.delegating({
    name: "generation.answer",
    implementation({ real, callers }: Wrapped, value: unknown) {
      if (isFunction(value)) {
        let caller = callers.get(value);
        if (!caller) {
          caller = callerFor({
            real,
            method: value
          });
          callers.set(value, caller);
        }

        return caller;
      }

      // Such as `window.tabGroups` or `context.secrets`, whose subscriptions must not outlive the generation either
      return isEventSource(value) ? wrap({ real: value }) : value;
    }
  });

  /**
   * A stand-in for `real` that calls its functions, getters and setters on `real` itself (VS Code's objects keep
   * #private fields, which a proxy `this` cannot reach) and tracks every disposable those calls return.
   */
  function wrap<T extends object>({
    real,
    overrides
  }: {
    real: T;
    /**
     * Properties answered in place of the real ones,
     * which replace those an earlier call gave
     */
    overrides?: Readonly<Record<PropertyKey, unknown>>;
  }) {
    const known = wrappers.get(real);
    if (known !== undefined) {
      known.record.extra = overrides ?? known.record.extra;
      return standingFor({
        real,
        proxy: known.proxy
      });
    }

    const record: Wrapped = {
      real,
      extra: overrides ?? {},
      callers: new WeakMap(),
      answer: value => value
    };
    record.answer = answerFor(record);
    const proxy = forward(record);
    wrappers.set(real, {
      record,
      proxy
    });
    return standingFor({
      real,
      proxy
    });
  }

  /** The wrapper as what it stands for. */
  function standingFor<Real extends object>({ real, proxy }: { real: Real; proxy: object }) {
    // A function's wrapper is an object, whose members are what is asked of it
    const isWrapper = isStandInFor(real);
    if (!isWrapper(proxy)) {
      throw new TypeError("No wrapper");
    }

    return proxy;
  }

  /**
   * Disposes what an entrypoint created, or everything with no `scope`, newest first; one failing dispose does not
   * stop the rest.
   * @returns The errors the disposes threw
   */
  function dispose(scope?: string) {
    function isDisposed(entry: { scope: string | undefined }) {
      return scope === undefined || entry.scope === scope;
    }
    const disposables = state.created.filter(isDisposed).map(({ value }) => value);
    state.created = state.created.filter(entry => !isDisposed(entry));
    return disposeAll(disposables.reverse());
  }

  return store.escape({
    prefix: "generation",
    functions: {
      /** Whether the running code was entered as an entrypoint's, which asks no stack. */
      isEntered: () => storage.getStore() !== undefined,
      currentScope,
      run,
      track,
      adopt: adoptResult,
      caller: callerFor,
      wrap,
      dispose
    }
  });
}
