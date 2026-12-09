// What the operations need of a registry, and the one used where nothing swaps: a built extension has no session, so
// this only counts operations, bounds them and ends them
import { AbortCause, DEFAULT_MAX_OPERATION_MINUTES, OperationKind } from "#shared/native/operations/types.ts";
import type { ContinuityValue, PortListener } from "#shared/native/operations/types.ts";

const MS_PER_MINUTE = 60_000;

/** The channel an operation reports through. */
export interface RegistryPort<Value> {
  send(value: Value): void;
  latest(): Value | undefined;
  listen(listener: PortListener<Value>): () => unknown;
}

/** One operation in a registry. */
export interface Operation {
  readonly id: number;
  readonly name: string;
  readonly key: string | undefined;
  readonly kind: (typeof OperationKind)[keyof typeof OperationKind];
  readonly policy: ContinuityValue;
  readonly startedAt: number;
  readonly signal: AbortSignal;
  /** Resolves once it ended, and never rejects. */
  readonly done: Promise<void>;
  /** What the opener keeps with it. */
  value: unknown;
  port(): RegistryPort<unknown>;
}

/** What `runDetached` and `holdResource` need of a registry; the session's `live/operations.cjs` answers it too. */
export interface OperationsHost {
  open(parts: {
    name: string;
    key?: string;
    kind: Operation["kind"];
    policy: ContinuityValue;
    maxMinutes?: number | undefined;
    onEnd?: (operation: Operation) => unknown;
  }): Operation;
  running(name?: string): Operation[];
  byKey(key: string): Operation | undefined;
  run<Result>(parts: { operation: Operation; task: () => Result }): Result;
  endOperation(operation: Operation): void;
  abort(parts: { operation: Operation; reason?: unknown }): void;
  dispose(): void;
}

/** Values pass untyped; a reader guards what it takes. */
function createChannel() {
  const listeners = new Set<PortListener<unknown>>();
  let last: { value: unknown } | undefined;
  const channel: RegistryPort<unknown> = {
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
  return channel;
}

/** A registry for code that is never swapped. */
export function createUnswappedRegistry() {
  const open = new Map<
    number,
    {
      operation: Operation;
      end: (reason?: unknown) => void;
    }
  >();
  let next = 1;

  function running(name?: string) {
    const all = [...open.values()].map(({ operation }) => operation);
    return name === undefined ? all : all.filter(operation => operation.name === name);
  }

  function abort({ operation, reason }: { operation: Operation; reason?: unknown }) {
    open.get(operation.id)?.end(reason);
  }

  const registry: OperationsHost = {
    open({ name, key, kind, policy, maxMinutes = DEFAULT_MAX_OPERATION_MINUTES, onEnd }) {
      const keyed = key === undefined ? undefined : registry.byKey(key);
      if (keyed) {
        return keyed;
      }

      const controller = new AbortController();
      const done = Promise.withResolvers<void>();
      const channel = createChannel();
      const operation: Operation = {
        id: next++,
        name,
        key,
        kind,
        policy,
        startedAt: Date.now(),
        signal: controller.signal,
        done: done.promise,
        value: undefined,
        port: () => channel
      };
      const isBounded = kind !== OperationKind.RESOURCE;
      const timer = isBounded
        ? setTimeout(
            () =>
              abort({
                operation,
                reason: AbortCause.MAX_HOLD
              }),
            maxMinutes * MS_PER_MINUTE
          )
        : undefined;
      timer?.unref();
      open.set(operation.id, {
        operation,
        end(reason) {
          if (reason !== undefined) {
            controller.abort(reason);
          }

          open.delete(operation.id);
          clearTimeout(timer);
          done.resolve();
          Promise.resolve()
            .then(() => onEnd?.(operation))
            .catch(() => undefined);
        }
      });
      return operation;
    },
    running,
    byKey: key => running().find(operation => operation.key === key),
    run: ({ task }) => task(),
    endOperation: operation => open.get(operation.id)?.end(),
    abort,
    dispose() {
      for (const operation of running()) {
        abort({
          operation,
          reason: AbortCause.SHUTDOWN
        });
      }
    }
  };
  return registry;
}
