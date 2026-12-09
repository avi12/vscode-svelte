// What a step of the swapping modules answers: its value, or the typed reason it failed. A throw is left to the places
// VS Code's own API or the loader contract demand one

/** Why a step failed; the log and the status line say it by this name. */
export const Reason = Object.freeze({
  LOAD_FAILED: "load-failed",
  ACTIVATE_FAILED: "activate-failed",
  DEACTIVATE_FAILED: "deactivate-failed",
  NOT_RUNNING: "not-running",
  ILLEGAL_TRANSITION: "illegal-transition",
  GRAPH_BROKEN: "graph-broken",
  STOP_FAILED: "stop-failed",
  TAKEOVER_LOST: "takeover-lost"
});

/**
 *
 */
export type ReasonKind = (typeof Reason)[keyof typeof Reason];
/**
 *
 */
export interface Failure {
  /** One of `Reason`. */
  kind: ReasonKind;
  /** The first line of what went wrong. */
  message: string;
  /** What was thrown, for the full text in the log. */
  cause?: unknown;
  /** For a failed switch: whether the previous version runs again. */
  isRestored?: boolean;
}
/**
 *
 */
export type Result<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      error: Failure;
    };

/**
 *
 */
export function ok<T>(value: T): {
  ok: true;
  value: T;
} {
  return {
    ok: true,
    value
  };
}

/**
 *
 */
export function fail({
  kind,
  cause,
  message,
  isRestored
}: {
  kind: ReasonKind;
  cause?: unknown;
  message?: string;
  isRestored?: boolean;
}): {
  ok: false;
  error: Failure;
} {
  const [first = ""] = String(message ?? Object(cause).message ?? cause ?? kind).split("\n");

  const error: Failure = {
    kind,
    message: first
  };
  if (cause !== undefined) {
    error.cause = cause;
  }

  if (isRestored !== undefined) {
    error.isRestored = isRestored;
  }

  return {
    ok: false,
    error
  };
}

/** @param failure - The line the log carries: the reason, then what was said. */
export function describeFailure({ kind, message }: Failure) {
  return `${kind}: ${message}`;
}
