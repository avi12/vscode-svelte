// The operations in flight: work that outlasts the swap of the code that began it. What an operation's tasks start is
// owned by the operation (through the handles' `keep`), so a release of its generation leaves it, and it ends with
// `endOperation`, or when the bound on how long an operation may run is up

import type { Store } from "#runtime/swap/kernel.ts";

import { Lifetime } from "./handles/registry.ts";
import type { OwningModule, Handles } from "./handles/registry.ts";
import { currentInvocation, invoke } from "./invocations.ts";

// The timers as they are when this loads, before any patch, as the bound is no handle of a generation
const { setTimeout: nativeSetTimeout, clearTimeout: nativeClearTimeout } = globalThis;
/** What an operation is: a call that is running, a progress shown, work detached from any call, or a resource that stays open. */
export const OperationKind = Object.freeze({
  INVOCATION: "invocation",
  PROGRESS: "progress",
  DETACHED: "detached",
  RESOURCE: "resource"
} as const);
/** What a swap does to an operation: leaves it, hands it to the newest generation, or ends it. */
export const SwapPolicy = Object.freeze({
  KEEP: "keep",
  TRANSFER: "transfer",
  CLOSE_ON_SWAP: "close-on-swap"
} as const);
/** Why an operation's signal aborted, which is the signal's `reason`. Must match `shared/native/operations/types.ts`. */
export const AbortCause = Object.freeze({
  USER: "user",
  SHUTDOWN: "shutdown",
  MAX_HOLD: "max-hold"
} as const);
/**
 *
 */
export type OperationKindName = (typeof OperationKind)[keyof typeof OperationKind];
/**
 *
 */
export type SwapPolicyName = (typeof SwapPolicy)[keyof typeof SwapPolicy];
const MINUTE_MS = 60_000;
export const DEFAULT_MAX_OPERATION_MINUTES = 30;
const OPERATION_KEY_PREFIX = "operation:";
const UNKNOWN_ORIGIN = "unknown";

/** A typed channel an operation reports through, which new code may read */
interface Port<T> {
  /** See the type */
  send: (value: T) => void;
  /** The last value sent */
  latest: () => T | undefined;
  /** Returns what stops listening */
  listen: (listener: (value: T) => void) => () => void;
}
interface Operation {
  /** See the type */
  id: number;
  /** See the type */
  kind: OperationKindName;
  /** See the type */
  policy: SwapPolicyName;
  /** See the type */
  name: string;
  /** The session or client id an outside event closes it by */
  key: string | undefined;
  /** The entrypoint that owns it */
  scope: string | undefined;
  /** The generation that owns it */
  generation: number;
  /** What started it: the call it opened in, or `unknown` outside one */
  origin: string;
  /** When it opened, in milliseconds since the epoch */
  startedAt: number;
  /** How long it may run; a resource has no bound */
  maxMinutes: number | undefined;
  /** What the opener keeps with it: a resource, or the promise of a task's result */
  value: unknown;
  /** See the type */
  settled: boolean;
  /** Resolves once it settled, and never rejects */
  done: Promise<void>;
  /** How many handles it holds now */
  handles: number;
  /** Aborted only by `abort`, the bound, or the extension's end, never by a swap */
  signal: AbortSignal;
  /** See the type */
  port: <T>() => Port<T>;
}
type Slot = OwningModule & { operation: Operation };

/**
 *
 */
export function createOperations({
  handles,
  store,
  maxOperationMinutes = DEFAULT_MAX_OPERATION_MINUTES,
  onCutOff = () => undefined,
  schedule = (task, delay) => nativeSetTimeout(task, delay),
  unschedule = timer => nativeClearTimeout(timer as NodeJS.Timeout)
}: {
  handles: Handles;
  store: Store;
  /** The bound; settable later with `setMaxOperationMinutes` */
  maxOperationMinutes?: number;
  /** Told when the bound ended an operation */
  onCutOff?: (operation: Operation) => unknown;
  /** A timer no swap ends */
  schedule?: (task: () => void, delay: number) => { unref?: () => unknown };
  unschedule?: (timer: object) => unknown;
}) {
  const state = store.state({
    name: "operations",
    create: () => ({
      slots: new Map() as Map<
        number,
        {
          slot: Slot;
          abort: AbortController;
          finish: () => void;
          timer: object | undefined;
          onEnd?: ((operation: Operation) => unknown) | undefined;
        }
      >,
      next: 1,
      limit: maxOperationMinutes,
      listeners: new Set() as Set<(operation: Operation) => void>
    })
  });

  /** @param minutes - The bound of operations opened from now on */
  function setMaxOperationMinutes(minutes: number = DEFAULT_MAX_OPERATION_MINUTES) {
    state.limit = minutes;
  }

  function running(name?: string) {
    const open = [...state.slots.values()].map(entry => entry.slot.operation);
    return name === undefined ? open : open.filter(operation => operation.name === name);
  }

  /**
   * @param parts - `shouldReuse` returns the running operation of that name and kind, if there is one. A `RESOURCE` has no bound: it
   *   stays until closed. `onEnd` runs once the operation ended, however it did
   */
  function open({
    name,
    key,
    scope = currentInvocation()?.scope,
    generation = 0,
    shouldReuse = false,
    kind = OperationKind.DETACHED,
    policy = SwapPolicy.KEEP,
    value,
    maxMinutes,
    onEnd
  }: {
    name: string;
    key?: string;
    scope?: string | undefined;
    generation?: number;
    shouldReuse?: boolean;
    kind?: OperationKindName;
    policy?: SwapPolicyName;
    value?: unknown;
    maxMinutes?: number | undefined;
    onEnd?: (operation: Operation) => unknown;
  }) {
    const keyed = key === undefined ? undefined : byKey(key);
    const existing = keyed ?? (shouldReuse ? running(name).find(operation => operation.kind === kind) : undefined);
    if (existing) {
      return existing;
    }

    const id = state.next++;
    const abort = new AbortController();
    const { promise: done, resolve } = Promise.withResolvers();

    let sole: Port<unknown> | undefined;

    const slot: Slot = {
      key: `${OPERATION_KEY_PREFIX}${id}`,
      file: `${OPERATION_KEY_PREFIX}${name}`,
      lifetime: Lifetime.OPERATION,
      operation: {
        id,
        kind,
        policy,
        name,
        key,
        scope,
        generation,
        origin: currentInvocation()?.label || UNKNOWN_ORIGIN,
        startedAt: Date.now(),
        maxMinutes: kind === OperationKind.RESOURCE ? undefined : (maxMinutes ?? state.limit),
        value,
        settled: false,
        done,
        signal: abort.signal,
        get handles() {
          return handles.countOwned(slot);
        },
        port() {
          sole ??= createPort();
          return sole as unknown as Port<never>;
        }
      } as unknown as Operation
    };
    const { maxMinutes: bound } = slot.operation;
    const timer = bound === undefined ? undefined : schedule(() => cutOff(slot.operation), bound * MINUTE_MS);
    timer?.unref?.();
    state.slots.set(id, {
      slot,
      abort,
      finish: () => resolve(undefined),
      onEnd,
      timer
    });
    return slot.operation;
  }

  function cutOff(operation: Operation) {
    abort({
      operation,
      reason: AbortCause.MAX_HOLD
    });
    onCutOff(operation);
  }

  function byKey(key: string) {
    return running().find(operation => operation.key === key);
  }

  /** An outside event, such as a debug session's end or a client's stop, ends what it keyed. */
  function close(key: string) {
    const operation = byKey(key);
    if (operation) {
      endOperation(operation);
    }
  }

  /**
   * Runs `task` as the operation's: what it starts, then or later, ends with the operation, not with a generation. It is
   * an invocation of its own, so a child process it starts ends with the operation too.
   */
  function run<T>({ operation, task }: { operation: Operation; task: () => T }) {
    const entry = state.slots.get(operation.id);
    return entry
      ? (handles.keep({
          owner: entry.slot,
          task: () =>
            invoke({
              label: operation.name,
              scope: operation.scope,
              isOperation: true,
              task
            })
        }) as T)
      : task();
  }

  /** The operation is over: ends its handles and frees its place. */
  function endOperation(operation: Operation) {
    const entry = state.slots.get(operation.id);
    if (!entry) {
      return;
    }

    state.slots.delete(operation.id);

    if (entry.timer) {
      unschedule(entry.timer);
    }

    operation.settled = true;
    try {
      handles.endOwner(entry.slot);
    } finally {
      entry.finish();
      settleEnd({
        entry,
        operation
      });
      tell(operation);
    }
  }

  function tell(operation: Operation) {
    for (const listener of state.listeners) {
      try {
        listener(operation);
      } catch {
        // One listener's failure must not stop the others
      }
    }
  }

  /**
   * Calls `listener` for every operation that ends, however it does.
   * @returns What stops listening
   */
  function onSettled(listener: (operation: Operation) => void) {
    state.listeners.add(listener);
    return () => state.listeners.delete(listener);
  }

  function settleEnd({
    entry,
    operation
  }: {
    entry: { onEnd?: ((operation: Operation) => unknown) | undefined };
    operation: Operation;
  }) {
    try {
      Promise.resolve(entry.onEnd?.(operation)).catch(() => undefined);
    } catch {
      // What the opener closes with must not stop the rest
    }
  }

  /** Aborts its signal, then ends it. */
  function abort({ operation, reason }: { operation: Operation; reason?: unknown }) {
    state.slots.get(operation.id)?.abort.abort(reason);
    endOperation(operation);
  }

  /**
   * A swap of `scope` up to `generation`: operations of that policy `CLOSE_ON_SWAP` end, `TRANSFER` ones move to
   * `next`, `KEEP` ones are left alone.
   */
  function swapped({ scope, generation, next }: { scope: string | undefined; generation: number; next: number }) {
    for (const operation of running()) {
      // Work opened outside any generation's code (no scope) is closed by any swap when it asks to
      const isUnscoped = operation.scope === undefined && operation.policy === SwapPolicy.CLOSE_ON_SWAP;
      const isOther = !isUnscoped && (operation.scope !== scope || operation.generation > generation);
      if (isOther) {
        continue;
      }

      if (operation.policy === SwapPolicy.CLOSE_ON_SWAP) {
        endOperation(operation);
      } else if (operation.policy === SwapPolicy.TRANSFER) {
        operation.generation = next;
      }
    }
  }

  /** What is in flight, for what shows it. */
  function list() {
    return running().map(({ id, kind, policy, name, scope, generation, handles: held }) => ({
      id,
      kind,
      policy,
      name,
      scope,
      generation,
      handles: held
    }));
  }

  /** The extension ends: every operation is aborted. */
  function dispose() {
    for (const operation of running()) {
      abort({
        operation,
        reason: AbortCause.SHUTDOWN
      });
    }
  }

  return {
    open,
    byKey,
    close,
    running,
    run,
    onSettled,
    settle: endOperation,
    endOperation,
    abort,
    list,
    swapped,
    dispose,
    setMaxOperationMinutes
  };
}

/**
 * What `host/generations.cjs` reads of the registry: the open operations of an entrypoint, as views; each that ends;
 * the end of one; and a swap. A resource is no work to wait for, so it is not listed
 */
export function createOperationsPort(registry: ReturnType<typeof createOperations>) {
  function viewOf({ id, name, scope, generation, kind, origin, startedAt, signal, maxMinutes }: Operation) {
    return {
      id: String(id),
      name,
      scope: scope ?? "",
      generation,
      kind,
      origin,
      startedAt,
      cutOffMinutes: signal.reason === AbortCause.MAX_HOLD ? maxMinutes : undefined
    };
  }

  function isWork({ kind }: Operation) {
    return kind !== OperationKind.RESOURCE;
  }
  return {
    running: (scope: string) =>
      registry
        .running()
        .filter(operation => isWork(operation) && operation.scope === scope)
        .map(viewOf),
    onSettled: (scope: string, callback: (view: ReturnType<typeof viewOf>) => void) =>
      registry.onSettled(operation => {
        if (isWork(operation) && operation.scope === scope) {
          callback(viewOf(operation));
        }
      }),
    end(view: { id: string }) {
      const operation = registry.running().find(({ id }) => String(id) === view.id);
      if (operation) {
        registry.endOperation(operation);
      }
    },
    swapped: registry.swapped
  };
}

function createPort<T>(): Port<T> {
  const listeners: Set<(value: T) => void> = new Set();

  let last: { value: T } | undefined;
  return {
    send(value) {
      last = { value };
      for (const listener of listeners) {
        listener(value);
      }
    },
    latest: () => last?.value,
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
