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

/** One of `Reason`. */
export type ReasonKind = (typeof Reason)[keyof typeof Reason];
/** Why a step failed. */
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
/** What a step answers: its value, or why it failed. */
export type Result<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      error: Failure;
    };

/** A step that worked, with its value. */
export function ok<T>(value: T) {
  return {
    ok: true as const,
    value
  };
}

/** A step that failed, with why. */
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
}) {
  const [first = ""] = String(message ?? messageOf(cause) ?? cause ?? kind).split("\n");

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
    ok: false as const,
    error
  };
}

/** The `message` of what was thrown, if it has one. Without zod, as the runtime fails before it is given it. */
export function messageOf(thrown: unknown) {
  return typeof thrown === "object" && thrown !== null && "message" in thrown ? thrown.message : undefined;
}

/**
 * Says a failure in one line.
 * @param failure - The line the log carries: the reason, then what was said.
 */
export function describeFailure({ kind, message }: Failure) {
  return `${kind}: ${message}`;
}
