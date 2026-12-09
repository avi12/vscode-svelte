// What the loader writes to its output channel about errors

/** Writes a line to the log. */
export type Log = (message: string) => void;

/** The stack, plus Vite's code frame when the stack doesn't carry it. */
export function describeError(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return String(error);
  }

  const details: {
    stack?: unknown;
    message?: unknown;
    frame?: unknown;
  } = error;
  const { stack, message, frame } = details;
  const text = String(stack ?? message ?? error);
  return typeof frame === "string" && !text.includes(frame) ? `${text}\n${frame}` : text;
}

/** Logs what disposing threw. */
export function logDisposeErrors({
  errors,
  log
}: {
  /** What disposing threw; the rest was disposed regardless. */
  errors: unknown[];
  log: Log;
}) {
  for (const error of errors) {
    log(`A disposable threw while disposing\n${describeError(error)}`);
  }
}
