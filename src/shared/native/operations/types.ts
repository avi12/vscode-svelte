// The types of detached operations, which `vscode-svelte/native` exports and the runtime's session reads
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { AbortCause } from "#shared/native/operations/key.cjs";

export { AbortCause };
/** One of the {@link AbortCause} values. */
export type AbortCauseValue = (typeof AbortCause)[keyof typeof AbortCause];

/** What `reuse` can be. */
export const Reuse = { BY_NAME: "name" } as const;

/** How long an operation may run before it is cut off, unless `maxMinutes` says otherwise. */
export const DEFAULT_MAX_OPERATION_MINUTES = 30;

/** What a listener of a port gets. */
export type PortListener<Value> = (value: Value) => void;

/** A typed channel from an operation to whoever reads it, new code after a swap included. */
export interface OperationPort<Value> {
  /** Sends a value to every listener, and keeps it as the latest. */
  post(value: Value): void;
  /** The latest value that the guard accepts, or `undefined`. */
  latest(): Value | undefined;
  /** Calls `listener` for each later value that the guard accepts; the latest one is replayed at once. */
  subscribe(listener: PortListener<Value>): () => void;
}

/** What `runDetached` takes besides the task. */
export interface DetachedOptions<Result> {
  /** Tells the result of a reused operation, which may have been started by other code; needed with `reuse`. */
  isResult?: (value: unknown) => value is Result;
  /** `"name"`: when an operation of this name runs, return it rather than starting a second. */
  reuse?: (typeof Reuse)[keyof typeof Reuse];
  /** Cuts the operation off after this many minutes; default {@link DEFAULT_MAX_OPERATION_MINUTES}. */
  maxMinutes?: number;
}

/** The part of an operation that every holder sees. */
export interface OperationView {
  readonly name: string;
  readonly id: number;
  /** When it started, in milliseconds since the epoch. */
  readonly startedAt: number;
  /** Settles when it ends, with what it returned or threw. */
  readonly done: Promise<unknown>;
  /** A typed port; `guard` keeps what another version of the code sent from being read as the wrong type. */
  port<Value>(guard: (value: unknown) => value is Value): OperationPort<Value>;
  /** Asks it to stop, as the user's cancel does. */
  cancel(): void;
}

/** What `runDetached` returns. */
export interface DetachedHandle<Result> extends OperationView {
  readonly done: Promise<Result>;
  /** `true` when `reuse` returned an operation that was already running. */
  readonly isReused: boolean;
}

/** What the task gets. */
export interface DetachedContext {
  /** Aborts on the user's cancel, the end of the extension or the time limit, never on a swap. */
  signal: AbortSignal;
  /** The operation's own port, for the task to post to; read it back with {@link OperationView.port}. */
  post(value: unknown): void;
}

/** One running operation, as kept in the slot. */
export interface OperationRecord {
  id: number;
  name: string;
  startedAt: number;
  controller: AbortController;
  done: Promise<unknown>;
  latest: {
    value: unknown;
    has: boolean;
  };
  listeners: Set<PortListener<unknown>>;
}

/** One held resource, as kept in the slot. */
export interface ResourceRecord {
  name: string;
  continuity: ContinuityValue;
  value: unknown;
  controller: AbortController;
  latest: {
    value: unknown;
    has: boolean;
  };
  listeners: Set<PortListener<unknown>>;
  close(): Promise<void>;
}

const slotSchema = z.object({
  running: z.custom<Map<string, OperationRecord>>(value => value instanceof Map),
  resources: z.custom<Map<string, ResourceRecord>>(value => value instanceof Map),
  counter: z.object({ next: z.number() })
});

/** What the slot holds. */
export interface OperationsState {
  running: Map<string, OperationRecord>;
  resources: Map<string, ResourceRecord>;
  counter: { next: number };
}

/** Whether a value is the slot's state. */
export const isOperationsState = createGuard(slotSchema);

/** What happens to a long-lived resource when the code that opened it is swapped. */
export const Continuity = {
  /** It stays open and the new code asking for the same name gets the same resource. */
  KEEP: "keep",
  /** It stays open, and the new code takes it over together with the state the old code posted to its port. */
  TRANSFER: "transfer",
  /** It closes at the swap, and the new code opens its own. */
  CLOSE_ON_SWAP: "close-on-swap"
} as const;
/** One of the {@link Continuity} values. */
export type ContinuityValue = (typeof Continuity)[keyof typeof Continuity];

/** What `holdResource` takes. */
export interface ResourceSpec<Resource> {
  /** What the resource is called, which is how new code finds it. */
  name: string;
  continuity: ContinuityValue;
  /** Opens it; `signal` aborts at the end of the extension, never at a swap (unless `CLOSE_ON_SWAP`). */
  open(signal: AbortSignal): Resource | Promise<Resource>;
  /** Closes it, once, whatever the cause. */
  close(resource: Resource): void | Promise<void>;
  /** Tells a resource that `open` or another version of the code made from a foreign value. */
  isResource(value: unknown): value is Resource;
}

/** A resource that outlives a generation until it is released. */
export interface HeldResource<Resource> {
  readonly name: string;
  readonly resource: Resource;
  /** `true` when an earlier generation opened it and this call took it. */
  readonly isTaken: boolean;
  /** The typed state port that `TRANSFER` carries to the next generation. */
  port<State>(guard: (value: unknown) => value is State): OperationPort<State>;
  /** Closes it now. */
  release(): Promise<void>;
}

/** What a host slot may offer for generations; absent in tests and where nothing swaps. */
export interface GenerationHost {
  /** Calls `callback` when the generation that is current now is retired by a swap. */
  onRetire(callback: () => void): void;
}
