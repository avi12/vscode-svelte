// The types of detached operations, which `vscode-svelte/native` exports and the runtime's session reads
// What a host imports of these may not come from a CommonJS file, so the constants the runtime shares are written here
// and in `live/operations.cjs`; a test keeps the two the same

/** Why an operation's signal aborted, which is the signal's `reason`. */
export const AbortCause = {
  USER: "user",
  SHUTDOWN: "shutdown",
  MAX_HOLD: "max-hold"
} as const;
/** One of the {@link AbortCause} values. */
export type AbortCauseValue = (typeof AbortCause)[keyof typeof AbortCause];

/** What `reuse` can be. */
export const Reuse = { BY_NAME: "name" } as const;

/** How long an operation may run before it is cut off, unless `maxMinutes` says otherwise. */
export const DEFAULT_MAX_OPERATION_MINUTES = 30;

/** The `globalThis` slot the session publishes its registry in; the key of `Symbol.for`. */
export const OPERATIONS_SLOT_KEY = "vscode-svelte.operations";

/** What kind of work an operation is. */
export const OperationKind = {
  INVOCATION: "invocation",
  PROGRESS: "progress",
  DETACHED: "detached",
  RESOURCE: "resource"
} as const;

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

/** What `runDetached` takes. */
export interface DetachedParts<Result> {
  /** What it is called, which is how new code finds it. */
  name: string;
  /** The work; its result is the operation's. */
  task: (context: DetachedContext) => Promise<Result>;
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
