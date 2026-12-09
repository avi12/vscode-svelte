/**
 *
 */
export interface Disposable {
  dispose(): unknown;
}

/**
 *
 */
export function isDisposable(value: unknown): value is Disposable {
  return typeof value === "object" && value !== null && "dispose" in value && typeof value.dispose === "function";
}

/**
 * Disposes each in order, guarding every one.
 * @returns The errors the disposes threw
 */
export function disposeAll(disposables: Iterable<Disposable>): unknown[] {
  const errors: unknown[] = [];
  for (const disposable of disposables) {
    try {
      disposable.dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

/** Where a handle is on its way out: made and running, being cancelled, then gone. */
export const Phase = Object.freeze({
  LIVE: "live",
  DISPOSING: "disposing",
  DISPOSED: "disposed"
} as const);
/**
 *
 */
export type PhaseName = (typeof Phase)[keyof typeof Phase];

/** Each phase, with the ones it may move to; a handle that ends by itself skips `DISPOSING`. */
export const MOVES = Object.freeze({
  [Phase.LIVE]: [Phase.DISPOSING, Phase.DISPOSED],
  [Phase.DISPOSING]: [Phase.DISPOSED],
  [Phase.DISPOSED]: []
} as Record<PhaseName, readonly PhaseName[]>);

/**
 * The phase of a handle noted before phases existed, which a newer version of this module may find in the store.
 */
export function phaseOf(handle: { phase?: PhaseName }): PhaseName {
  return handle.phase ?? Phase.LIVE;
}

/** Moves the handle to `to` if the table allows it. */
export function advance({ handle, to }: { handle: { phase?: PhaseName }; to: PhaseName }):
  | { ok: true }
  | {
      ok: false;
      error: {
        reason: "illegal-move";
        from: PhaseName;
        to: PhaseName;
      };
    } {
  const from = phaseOf(handle);
  if (!MOVES[from].includes(to)) {
    return {
      ok: false,
      error: {
        reason: "illegal-move",
        from,
        to
      }
    };
  }

  handle.phase = to;
  return { ok: true };
}
