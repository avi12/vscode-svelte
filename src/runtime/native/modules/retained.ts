// What the edits cost the extension host: Node never unloads an ECMAScript module, so every version of a host module
// it loaded stays for the window's life. Counted here, so the dev log can say when a reload would give memory back

/** Past either, the dev log suggests reloading the window; a developer's own choice, never done for them. */
export const RetainedLimit = {
  /** Versions of host modules loaded since the window started. */
  VERSIONS: 500,
  /** Their source, in mebibytes: what Node keeps is a multiple of it (source, compiled code, the module record). */
  SOURCE_MEBIBYTES: 50
} as const;

const MEBIBYTE = 1024 * 1024;

/**
 * Counts the module versions Node loaded and their source, and says once when a limit is passed.
 *
 * @example
 * const retained = retainedVersions({ limits: RetainedLimit, warn: log });
 * retained.loaded(source);
 */
export function retainedVersions({
  limits,
  warn
}: {
  limits: {
    VERSIONS: number;
    SOURCE_MEBIBYTES: number;
  };
  warn: (message: string) => void;
}) {
  let versions = 0;
  let sourceBytes = 0;
  let isWarned = false;
  return {
    /** A version Node has just loaded, with its source. */
    loaded(source: string) {
      versions++;
      sourceBytes += Buffer.byteLength(source);
      const mebibytes = sourceBytes / MEBIBYTE;
      const isPast = versions > limits.VERSIONS || mebibytes > limits.SOURCE_MEBIBYTES;
      if (isPast && !isWarned) {
        isWarned = true;
        warn(
          `The extension host keeps every version of an edited module (${versions} versions, ` +
            `${mebibytes.toFixed(1)} MB of source, heap ${Math.round(process.memoryUsage().heapUsed / MEBIBYTE)} MB): ` +
            "reload the window when it suits you to give the memory back"
        );
      }
    },
    /** What was loaded so far. */
    totals: () => ({
      versions,
      sourceBytes
    })
  };
}
