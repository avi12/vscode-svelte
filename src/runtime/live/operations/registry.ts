// The operations in flight: work that outlasts the swap of the code that began it. What an operation's tasks start is
// owned by the operation (through the handles' `keep`), so a release of its generation leaves it, and it ends with
// `endOperation`, or when the bound on how long an operation may run is up

import { Lifetime } from "#runtime/live/handles/registry.ts";
import type { Handles, OwningModule } from "#runtime/live/handles/registry.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { createChannel } from "./channel.ts";
import type { Channel } from "./channel.ts";
import { currentInvocation, invoke } from "./invocations.ts";
import { AbortCause, DEFAULT_MAX_OPERATION_MINUTES, OperationKind, SwapPolicy } from "./kinds.ts";
import type { Operation, OperationKindName, SwapPolicyName } from "./kinds.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    operations: {
      slots: Map<number, Entry>;
      next: number;
      limit: number;
      listeners: Set<(operation: Operation) => void>;
    };
  }
}

// The timers as they are when this loads, before any patch, as the bound is no handle of a generation
const { setTimeout: nativeSetTimeout, clearTimeout: nativeClearTimeout } = globalThis;
const MINUTE_MS = 60_000;
const OPERATION_KEY_PREFIX = "operation:";
const UNKNOWN_ORIGIN = "unknown";

/** What the registry's own timer gives back: Node's object, or a number in a web worker. */
interface Timer {
  unref?: () => unknown;
}

const isNativeTimer = lazyGuard(z =>
  z.custom<NodeJS.Timeout | number>(value => typeof value === "number" || (typeof value === "object" && value !== null))
);

type Slot = OwningModule & { operation: Operation };

/** What the registry keeps of an open operation. */
interface Entry {
  slot: Slot;
  abort: AbortController;
  finish: () => void;
  timer: Timer | undefined;
  onEnd?: ((operation: Operation) => unknown) | undefined;
}

/** The registry of the session's operations. */
export function createOperations({
  handles,
  store,
  maxOperationMinutes = DEFAULT_MAX_OPERATION_MINUTES,
  onCutOff = () => undefined,
  schedule = (task, delay) => nativeSetTimeout(task, delay),
  unschedule = timer => {
    if (isNativeTimer(timer)) {
      nativeClearTimeout(timer);
    }
  }
}: {
  handles: Handles;
  store: Store;
  /** The bound; settable later with `setMaxOperationMinutes` */
  maxOperationMinutes?: number;
  /** Told when the bound ended an operation */
  onCutOff?: (operation: Operation) => unknown;
  /** A timer no swap ends */
  schedule?: (task: () => void, delay: number) => Timer;
  unschedule?: (timer: Timer) => unknown;
}) {
  const state = store.state({
    name: "operations",
    create: () => ({
      slots: new Map<number, Entry>(),
      next: 1,
      limit: maxOperationMinutes,
      listeners: new Set<(operation: Operation) => void>()
    })
  });

  /**
   * Changes the bound.
   * @param minutes - The bound of operations opened from now on
   */
  function setMaxOperationMinutes(minutes: number = DEFAULT_MAX_OPERATION_MINUTES) {
    state.limit = minutes;
  }

  function running(name?: string) {
    const open = [...state.slots.values()].map(entry => entry.slot.operation);
    return name === undefined ? open : open.filter(operation => operation.name === name);
  }

  /**
   * Opens an operation, or answers the running one that is asked for again.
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
    const { promise: done, resolve } = Promise.withResolvers<void>();

    let sole: Channel<unknown> | undefined;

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
          sole ??= createChannel();
          return sole;
        }
      }
    };
    const { maxMinutes: bound } = slot.operation;
    const timer = bound === undefined ? undefined : schedule(() => cutOff(slot.operation), bound * MINUTE_MS);
    timer?.unref?.();
    state.slots.set(id, {
      slot,
      abort,
      finish: () => resolve(),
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
      ? handles.keep({
          owner: entry.slot,
          task: () =>
            invoke({
              label: operation.name,
              scope: operation.scope,
              isOperation: true,
              task
            })
        })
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
