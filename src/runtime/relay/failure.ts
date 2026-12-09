// What a step of the relay answers: its value, or the typed reason it failed. A throw is left to the edges the platform
// demands one at: `fetch` rejecting, a stream erroring, a handler of the extension's code

import { ok } from "../host/state/result.ts";
import { FailureReason } from "./wire.generated.ts";

/**
 * Why a relay step failed. `upstream`, `taken-over` and `stalled` are the wire's `FailureReason`, which the relay
 * sends beside the message; the rest are what only this side can see.
 */
export const RelayFailure = Object.freeze({
  UPSTREAM: FailureReason.UPSTREAM,
  TAKEN_OVER: FailureReason.TAKEN_OVER,
  STALLED: FailureReason.STALLED,
  PIPE_CLOSED: "pipe-closed",
  START_FAILED: "start-failed",
  UNREADABLE_ANSWER: "unreadable-answer",
  ABORTED: "aborted",
  BINARY_UNAVAILABLE: "binary-unavailable",
  SCHEMA_UNAVAILABLE: "schema-unavailable",
  REQUEST_FAILED: "request-failed",
  HANDLER_FAILED: "handler-failed"
});

/**
 *
 */
export type RelayReason = (typeof RelayFailure)[keyof typeof RelayFailure];
/**
 *
 */
export interface Failed {
  /** One of `RelayFailure`. */
  reason: RelayReason;
  /** The first line of what went wrong. */
  message: string;
  /** What was thrown or said, for the full text. */
  cause?: unknown;
}
/**
 *
 */
export type RelayResult<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      error: Failed;
    };

/**
 *
 */
export function fail({ reason, cause, message }: { reason: RelayReason; cause?: unknown; message?: string }): {
  ok: false;
  error: Failed;
} {
  const [first = ""] = String(message ?? Object(cause).message ?? cause ?? reason).split("\n");

  const error: Failed = {
    reason,
    message: first
  };
  if (cause !== undefined) {
    error.cause = cause;
  }

  return {
    ok: false,
    error
  };
}

/** The edge to code that throws: its value, or the failure it threw as. */
export function attempt<T>({ run, reason }: { run: () => T; reason: RelayReason }): RelayResult<T> {
  try {
    return ok(run());
  } catch (cause) {
    return fail({
      reason,
      cause
    });
  }
}

/** `attempt` for code that rejects. */
export async function attemptAsync<T>({
  run,
  reason
}: {
  run: () => T | Promise<T>;
  reason: RelayReason;
}): Promise<RelayResult<T>> {
  try {
    return ok(await run());
  } catch (cause) {
    return fail({
      reason,
      cause
    });
  }
}

/** The error `fetch` rejects with for a failure: what the platform demands, with the reason beside the cause. */
export function toFetchError({ reason, message }: Failed) {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(message), { reason }) });
}

export { ok };
