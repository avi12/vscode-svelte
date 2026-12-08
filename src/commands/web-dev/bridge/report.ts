// How the bridge says what happened
/** Writes to the terminal of `dev`. */
export function log(message: string) {
  console.log(message);
}

/** What a thrown value says. */
export function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
