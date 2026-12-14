// Loading a module in a shared extension host that has no file handles to spare: another extension that opens
// thousands of files at once makes every open in the host fail with EMFILE until it is done, and the loader is
// replaced only by a window reload, so it waits for the host instead of failing the activation

/** How many more times a load is tried when the host has no handles to open the file with. */
export const EXHAUSTED_RETRIES = 5;
/** The wait before the first retry, which doubles each time: about eight seconds over all of them. */
export const FIRST_BACKOFF_MS = 250;
const EXHAUSTED_CODES = new Set(["EMFILE", "ENFILE"]);
const EXHAUSTED_MESSAGE = /too many open files/iu;

/** Whether the process had no handle left to open a file with, as Node words it with a code or only in the message. */
export function isExhausted(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const code: unknown = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return (typeof code === "string" && EXHAUSTED_CODES.has(code)) || EXHAUSTED_MESSAGE.test(error.message);
}

/**
 * Runs `load`, and again after a growing wait while it fails for want of file handles, which the shared extension host
 * runs out of when another extension opens thousands at once and frees again by itself; any other failure is thrown
 * at once, and so is the last one when the tries are spent.
 *
 * @example
 * const found = await loadWhenHandlesAllow({ load: () => require(file) });
 * @param options.load - Loads the module.
 * @param options.pause - Waits the given milliseconds; a timer when left out.
 * @returns What `load` returned.
 */
export async function loadWhenHandlesAllow<Loaded>({
  load,
  pause = milliseconds => new Promise<void>(resolve => setTimeout(resolve, milliseconds))
}: {
  load: () => Loaded;
  pause?: (milliseconds: number) => Promise<void>;
}) {
  for (let retry = 0; ; retry++) {
    try {
      return load();
    } catch (error) {
      const isWorthRetrying = isExhausted(error) && retry < EXHAUSTED_RETRIES;
      if (!isWorthRetrying) {
        throw error;
      }

      await pause(FIRST_BACKOFF_MS * 2 ** retry);
    }
  }
}
