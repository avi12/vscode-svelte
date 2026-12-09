// @ts-check
// The operations in flight: work that outlasts the swap of the code that began it. What an operation's tasks start is
// owned by the operation (through the handles' `keep`), so a release of its generation leaves it, and it ends with
// `endOperation`, or when the bound on how long an operation may run is up
"use strict";
const { Lifetime } = require("./handles/registry.cjs");
const { currentInvocation, invoke } = require("./invocations.cjs");

// The timers as they are when this loads, before any patch, as the bound is no handle of a generation
const { setTimeout: nativeSetTimeout, clearTimeout: nativeClearTimeout } = globalThis;
/** What an operation is: a call that is running, a progress shown, work detached from any call, or a resource that stays open. */
const OperationKind = Object.freeze(
  /** @type {const} */ ({
    INVOCATION: "invocation",
    PROGRESS: "progress",
    DETACHED: "detached",
    RESOURCE: "resource"
  })
);
/** What a swap does to an operation: leaves it, hands it to the newest generation, or ends it. */
const SwapPolicy = Object.freeze(
  /** @type {const} */ ({
    KEEP: "keep",
    TRANSFER: "transfer",
    CLOSE_ON_SWAP: "close-on-swap"
  })
);
/** Why an operation's signal aborted, which is the signal's `reason`. Must match `shared/native/operations/types.ts`. */
const AbortCause = Object.freeze(
  /** @type {const} */ ({
    USER: "user",
    SHUTDOWN: "shutdown",
    MAX_HOLD: "max-hold"
  })
);
/** @typedef {typeof OperationKind[keyof typeof OperationKind]} OperationKindName */
/** @typedef {typeof SwapPolicy[keyof typeof SwapPolicy]} SwapPolicyName */
const MINUTE_MS = 60_000;
const DEFAULT_MAX_OPERATION_MINUTES = 30;
const OPERATION_KEY_PREFIX = "operation:";
const UNKNOWN_ORIGIN = "unknown";

/**
 * @template T
 * @typedef {object} Port A typed channel an operation reports through, which new code may read
 * @property {(value: T) => void} send See the type
 * @property {() => T | undefined} latest The last value sent
 * @property {(listener: (value: T) => void) => () => void} listen Returns what stops listening
 */
/**
 * @typedef {object} Operation
 * @property {number} id See the type
 * @property {OperationKindName} kind See the type
 * @property {SwapPolicyName} policy See the type
 * @property {string} name See the type
 * @property {string | undefined} key The session or client id an outside event closes it by
 * @property {string | undefined} scope The entrypoint that owns it
 * @property {number} generation The generation that owns it
 * @property {string} origin What started it: the call it opened in, or `unknown` outside one
 * @property {number} startedAt When it opened, in milliseconds since the epoch
 * @property {number | undefined} maxMinutes How long it may run; a resource has no bound
 * @property {unknown} value What the opener keeps with it: a resource, or the promise of a task's result
 * @property {boolean} settled See the type
 * @property {Promise<void>} done Resolves once it settled, and never rejects
 * @property {number} handles How many handles it holds now
 * @property {AbortSignal} signal Aborted only by `abort`, the bound, or the extension's end, never by a swap
 * @property {<T>() => Port<T>} port See the type
 */
/** @typedef {import("./handles/registry.cjs").OwningModule & { operation: Operation }} Slot */

/**
 * @param {object} parts
 * @param {import("./handles/registry.cjs").Handles} parts.handles
 * @param {import("../swap/kernel.cjs").Store} parts.store
 * @param {number} [parts.maxOperationMinutes] The bound; settable later with `setMaxOperationMinutes`
 * @param {(operation: Operation) => unknown} [parts.onCutOff] Told when the bound ended an operation
 * @param {(task: () => void, delay: number) => { unref?: () => unknown }} [parts.schedule] A timer no swap ends
 * @param {(timer: object) => unknown} [parts.unschedule]
 */
function createOperations({
  handles,
  store,
  maxOperationMinutes = DEFAULT_MAX_OPERATION_MINUTES,
  onCutOff = () => undefined,
  schedule = (task, delay) => nativeSetTimeout(task, delay),
  unschedule = timer => nativeClearTimeout(/** @type {NodeJS.Timeout} */ (timer))
}) {
  const state = store.state({
    name: "operations",
    create: () => ({
      slots:
        /** @type {Map<number, { slot: Slot, abort: AbortController, finish: () => void, timer: object | undefined, onEnd?: ((operation: Operation) => unknown) | undefined }>} */ (
          new Map()
        ),
      next: 1,
      limit: maxOperationMinutes,
      listeners: /** @type {Set<(operation: Operation) => void>} */ (new Set())
    })
  });

  /** @param {number} [minutes] The bound of operations opened from now on */
  function setMaxOperationMinutes(minutes = DEFAULT_MAX_OPERATION_MINUTES) {
    state.limit = minutes;
  }

  /** @param {string} [name] */
  function running(name) {
    const open = [...state.slots.values()].map(entry => entry.slot.operation);
    return name === undefined ? open : open.filter(operation => operation.name === name);
  }

  /**
   * @param {{ name: string, key?: string, scope?: string | undefined, generation?: number, shouldReuse?: boolean, kind?: OperationKindName, policy?: SwapPolicyName, value?: unknown, maxMinutes?: number | undefined, onEnd?: (operation: Operation) => unknown }} parts
   *   `shouldReuse` returns the running operation of that name and kind, if there is one. A `RESOURCE` has no bound: it
   *   stays until closed. `onEnd` runs once the operation ended, however it did
   * @returns {Operation}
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
  }) {
    const keyed = key === undefined ? undefined : byKey(key);
    const existing = keyed ?? (shouldReuse ? running(name).find(operation => operation.kind === kind) : undefined);
    if (existing) {
      return existing;
    }

    const id = state.next++;
    const abort = new AbortController();
    const { promise: done, resolve } = Promise.withResolvers();
    /** @type {Port<unknown> | undefined} */
    let sole;
    /** @type {Slot} */
    const slot = {
      key: `${OPERATION_KEY_PREFIX}${id}`,
      file: `${OPERATION_KEY_PREFIX}${name}`,
      lifetime: Lifetime.OPERATION,
      operation: /** @type {Operation} */ (
        /** @type {unknown} */ ({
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
            return /** @type {Port<never>} */ (/** @type {unknown} */ (sole));
          }
        })
      )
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

  /** @param {Operation} operation */
  function cutOff(operation) {
    abort({
      operation,
      reason: AbortCause.MAX_HOLD
    });
    onCutOff(operation);
  }

  /** @param {string} key */
  function byKey(key) {
    return running().find(operation => operation.key === key);
  }

  /**
   * An outside event, such as a debug session's end or a client's stop, ends what it keyed.
   * @param {string} key
   */
  function close(key) {
    const operation = byKey(key);
    if (operation) {
      endOperation(operation);
    }
  }

  /**
   * Runs `task` as the operation's: what it starts, then or later, ends with the operation, not with a generation. It is
   * an invocation of its own, so a child process it starts ends with the operation too.
   * @template T
   * @param {{ operation: Operation, task: () => T }} parts
   */
  function run({ operation, task }) {
    const entry = state.slots.get(operation.id);
    return entry
      ? /** @type {T} */ (
          handles.keep({
            owner: entry.slot,
            task: () =>
              invoke({
                label: operation.name,
                scope: operation.scope,
                isOperation: true,
                task
              })
          })
        )
      : task();
  }

  /**
   * The operation is over: ends its handles and frees its place.
   * @param {Operation} operation
   */
  function endOperation(operation) {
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

  /** @param {Operation} operation */
  function tell(operation) {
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
   * @param {(operation: Operation) => void} listener
   * @returns {() => boolean} What stops listening
   */
  function onSettled(listener) {
    state.listeners.add(listener);
    return () => state.listeners.delete(listener);
  }

  /** @param {{ entry: { onEnd?: ((operation: Operation) => unknown) | undefined }, operation: Operation }} parts */
  function settleEnd({ entry, operation }) {
    try {
      Promise.resolve(entry.onEnd?.(operation)).catch(() => undefined);
    } catch {
      // What the opener closes with must not stop the rest
    }
  }

  /**
   * Aborts its signal, then ends it.
   * @param {{ operation: Operation, reason?: unknown }} parts
   */
  function abort({ operation, reason }) {
    state.slots.get(operation.id)?.abort.abort(reason);
    endOperation(operation);
  }

  /**
   * A swap of `scope` up to `generation`: operations of that policy `CLOSE_ON_SWAP` end, `TRANSFER` ones move to
   * `next`, `KEEP` ones are left alone.
   * @param {{ scope: string | undefined, generation: number, next: number }} parts
   */
  function swapped({ scope, generation, next }) {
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
 * @param {ReturnType<typeof createOperations>} registry
 */
function createOperationsPort(registry) {
  /** @param {Operation} operation */
  function viewOf({ id, name, scope, generation, kind, origin, startedAt, signal, maxMinutes }) {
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
  /** @param {Operation} operation */
  function isWork({ kind }) {
    return kind !== OperationKind.RESOURCE;
  }
  return {
    /** @param {string} scope */
    running: scope =>
      registry
        .running()
        .filter(operation => isWork(operation) && operation.scope === scope)
        .map(viewOf),
    /** @param {string} scope @param {(view: ReturnType<typeof viewOf>) => void} callback */
    onSettled: (scope, callback) =>
      registry.onSettled(operation => {
        if (isWork(operation) && operation.scope === scope) {
          callback(viewOf(operation));
        }
      }),
    /** @param {{ id: string }} view */
    end(view) {
      const operation = registry.running().find(({ id }) => String(id) === view.id);
      if (operation) {
        registry.endOperation(operation);
      }
    },
    swapped: registry.swapped
  };
}

/**
 * @template T
 * @returns {Port<T>}
 */
function createPort() {
  /** @type {Set<(value: T) => void>} */
  const listeners = new Set();
  /** @type {{ value: T } | undefined} */
  let last;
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

module.exports = {
  AbortCause,
  DEFAULT_MAX_OPERATION_MINUTES,
  OperationKind,
  SwapPolicy,
  createOperations,
  createOperationsPort
};
