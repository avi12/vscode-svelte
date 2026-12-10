// What `dev` asks of the running loader for a change its file watcher does not see, such as new dependencies

import { appendFileSync, readFileSync, unwatchFile, watchFile } from "node:fs";
import path from "node:path";

import { POLL_MILLISECONDS } from "#runtime/companions/poll-file.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isObject } from "#runtime/shared/zod/shapes.ts";

import { announceReader } from "./reader-announcement.ts";

/** Beside the installed entry, whose folder also holds this runtime. Must match `SIGNAL_FILE` of `protocol.ts`. */
const SIGNAL_FILE = path.resolve(__dirname, "..", "..", "..", "vscode-svelte.signal");
/** Where the host reports what a swap left running, beside the signal file. Must match `REPORT_FILE_SUFFIX` of `session/report.rs`. */
export const REPORT_FILE = `${SIGNAL_FILE}.report`;

function read(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** A signal as one line of JSON. */
const isEnvelope = lazyGuard(z =>
  z.object({
    name: z.string(),
    options: z.optional(z.unknown()),
    change: z.optional(z.unknown())
  })
);
/** What a change of the runtime names. */
const isChange = lazyGuard(z =>
  z.looseObject({
    modules: z.optional(z.array(z.string())),
    isRestartNeeded: z.optional(z.boolean())
  })
);

function asOptions(options: unknown) {
  return isObject(options) ? options : undefined;
}

function asChange(change: unknown) {
  return isChange(change) ? change : undefined;
}

/** What a line of a signal carries, none when it was only partly written or carries none. */
function readJson(json: string | undefined) {
  try {
    const parsed: unknown = json === undefined ? undefined : JSON.parse(json);
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * What a signal file says, from either of its formats: the envelope `{ name, millis, options, change }` as one line of
 * JSON, or the older lines `name millis`, the options, then the change. A `change` of the envelope is `{ kind: "swap",
 * modules }` or `{ kind: "restart", reason, modules }`; it reads as the older `{ modules, isRestartNeeded }`. None
 * when the file is only partly written.
 */
export function parseSignal(signal: string) {
  if (!signal.trimStart().startsWith("{")) {
    const [head = "", options, change] = signal.split("\n");
    const [name = ""] = head.split(" ");
    return {
      name,
      options: asOptions(readJson(options)),
      change: asChange(readJson(change))
    };
  }

  const envelope = readJson(signal);
  if (!isEnvelope(envelope)) {
    return undefined;
  }

  const { change } = envelope;
  return {
    name: envelope.name,
    options: asOptions(envelope.options),
    change: isObject(change)
      ? {
          modules: asChange(change)?.modules,
          isRestartNeeded: change["kind"] === "restart"
        }
      : undefined
  };
}

/**
 * Obeys each new signal, such as `reconfigure`, which may carry the loader options as they are now: `reconfigure`
 * starts the host modules anew, `replace` the loader's own runtime, whose change says what of it changed. Returns what
 * stops listening, which answers the signal obeyed last. While it listens, the reader announces beside the file which
 * formats it reads, for `dev` to choose by.
 */
export function listenForSignals({
  onReconfigure,
  onReplace,
  log,
  file = SIGNAL_FILE,
  seen
}: {
  onReconfigure: (options?: object) => void;
  onReplace: (
    options?: object,
    change?: { modules?: string[] | undefined; isRestartNeeded?: boolean | undefined }
  ) => void;
  log: (message: string) => void;
  file?: string;
  /** The one an earlier listener obeyed last; without it, the one there now */
  seen?: string | undefined;
}) {
  // A signal from before this activation was already obeyed by starting
  let last = seen ?? read(file);
  function check() {
    const signal = read(file);
    if (signal === last) {
      return;
    }

    const parsed = parseSignal(signal);
    // Half written: the next look reads the rest
    if (parsed === undefined) {
      return;
    }

    last = signal;
    const { name, options, change } = parsed;
    if (name === "reconfigure") {
      log("Starting the host modules anew");
      onReconfigure(options);
    }

    if (name === "replace") {
      log("Starting the changed loader");
      onReplace(options, change);
    }
  }
  watchFile(file, { interval: POLL_MILLISECONDS }, check);
  // One written since the earlier listener stopped
  check();
  const withdraw = announceReader(file);
  return () => {
    withdraw();
    unwatchFile(file, check);
    return last;
  };
}

/**
 * What the host tells `dev` about a swap, one JSON object a line: which operations it left running, and when one ends.
 * `dev` only reads it.
 * @param parts - Where the lines go
 * @returns Appends one line; never throws
 */
export function createReporter({ file }: { file: string }) {
  return (line: object) => {
    try {
      appendFileSync(
        file,
        `${JSON.stringify(line)}
`
      );
    } catch {
      // Reporting is for the dev's eyes; the swap does not depend on it
    }
  };
}

export { POLL_MILLISECONDS };
