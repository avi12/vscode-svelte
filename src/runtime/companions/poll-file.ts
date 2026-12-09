// Looks at a file by polling, since it may not exist yet and a watcher is no one's to rely on: a look is skipped by the
// file's stat, then by a hash of its contents, so what only touched or rewrote it as it was is no change. It requires
// nothing of the runtime, since `vscode-dev` copies it beside the TypeScript proxy

import { createHash } from "node:crypto";
import nodeFs from "node:fs";

/** How often a file is looked at. */
export const POLL_MILLISECONDS = 300;

interface FileSystem {
  /** The watcher by polling */
  watchFile: typeof nodeFs.watchFile;
  /** Stops it */
  unwatchFile: typeof nodeFs.unwatchFile;
  /** What the file holds */
  readFileSync: (file: string) => Buffer;
}

/** A hash of what `file` holds; of a file that does not exist, one no content has. */
function digestOf({ file, read }: { file: string; read: FileSystem["readFileSync"] }) {
  try {
    return `1${createHash("sha1").update(read(file)).digest("hex")}`;
  } catch {
    return "0";
  }
}

/**
 * Calls `onChange` once for each look at which the file's contents differ from the look before; the first look is
 * the file as it is now.
 * @returns Stops looking
 */
export function pollContents({
  file,
  onChange,
  interval = POLL_MILLISECONDS,
  isPersistent = true,
  system = nodeFs
}: {
  file: string;
  onChange: () => void;
  interval?: number;
  /** Whether the process stays alive for it */
  isPersistent?: boolean;
  /** The file system, for a test's */
  system?: FileSystem;
}): () => void {
  let seen = digestOf({
    file,
    read: system.readFileSync
  });
  /** The stat of the last look that read the file: an unchanged one is not read again. */
  let statOf = "";

  function listener(stat: nodeFs.Stats) {
    const key = `${stat.mtimeMs}:${stat.size}`;
    if (key === statOf) {
      return;
    }

    statOf = key;
    const next = digestOf({
      file,
      read: system.readFileSync
    });
    if (next === seen) {
      return;
    }

    seen = next;
    onChange();
  }

  system.watchFile(
    file,
    {
      interval,
      persistent: isPersistent
    },
    listener
  );
  return () => system.unwatchFile(file, listener);
}
