// Whether what a session hands to the next version of the runtime is of a shape that version can take over

/**
 * Raise it with any change to what is handed over: the state in the store, the records its stand-ins are bound to, the
 * members of a stand-in object VS Code holds, or the core's own fields. The entrypoints then restart.
 */
export const CORE_VERSION = 3;

/**
 * Takes over what the previous session released.
 * @param handed - What the previous session released
 * @returns It, or `undefined` once all it ran is stopped, to start anew
 */
export async function takeOver<
  Handed extends {
    version: number;
    discard?: (() => Promise<void>) | undefined;
  }
>(handed: Handed | undefined) {
  if (!handed) {
    return undefined;
  }

  const { discard } = handed;
  handed.discard = undefined;

  if (handed.version === CORE_VERSION) {
    return handed;
  }

  await discard?.();
  return undefined;
}
