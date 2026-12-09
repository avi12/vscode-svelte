// The closed sets of the operations in flight, and what one operation is

import type { Channel } from "./channel.ts";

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

/** One of the `OperationKind` values. */
export type OperationKindName = (typeof OperationKind)[keyof typeof OperationKind];

/** One of the `SwapPolicy` values. */
export type SwapPolicyName = (typeof SwapPolicy)[keyof typeof SwapPolicy];

/** How long an operation may run unless told otherwise. */
export const DEFAULT_MAX_OPERATION_MINUTES = 30;

/** One piece of work in flight. */
export interface Operation {
  /** Unique in its registry */
  id: number;
  /** What it is */
  kind: OperationKindName;
  /** What a swap does to it */
  policy: SwapPolicyName;
  /** What the opener calls it */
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
  /** Whether it ended */
  settled: boolean;
  /** Resolves once it settled, and never rejects */
  done: Promise<void>;
  /** How many handles it holds now */
  readonly handles: number;
  /** Aborted only by `abort`, the bound, or the extension's end, never by a swap */
  signal: AbortSignal;
  /** The one channel it reports through, made at its first use */
  port(): Channel<unknown>;
}
