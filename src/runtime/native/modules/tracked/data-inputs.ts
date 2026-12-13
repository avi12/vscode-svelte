// The files a host module reads with `fs`, which `dev` watches: an edit of one runs the modules that read it again, as
// an edit of an import does. A file the code imports is the server's to watch; this is for what it reads at runtime,
// such as a JSON file of docs. Event driven, one watcher per file, none while nothing reads

import { createHash } from "node:crypto";
import { readFileSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import path from "node:path";

/** How long edits of one file wait for each other, so a write that arrives in pieces runs the modules once. */
const QUIET_MILLISECONDS = 100;

/** What tells an edit from a read or a write of the same text: Windows reports every one as a change. */
function stampOf(file: string) {
  try {
    return createHash("sha1").update(readFileSync(file)).digest("hex");
  } catch {
    // A file that is gone is a change too, once it was there
    return "";
  }
}

interface WatchedFile {
  watcher: FSWatcher | undefined;
  stamp: string;
  modules: Set<string>;
  timer: NodeJS.Timeout | undefined;
}

/**
 * Watches the files that modules read.
 *
 * @example
 * const inputs = createDataInputs({ onChanged: ids => runAgain(ids) });
 * inputs.read({ module: "/ext/lib/docs.ts", file: "/ext/lib/docs.json" });
 */
export function createDataInputs({ onChanged }: { onChanged: (modules: string[]) => void }) {
  const watched: Map<string, WatchedFile> = new Map();

  function changed({ file, entry }: { file: string; entry: WatchedFile }) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      const stamp = stampOf(file);
      if (stamp === entry.stamp) {
        return;
      }

      entry.stamp = stamp;
      onChanged([...entry.modules]);
    }, QUIET_MILLISECONDS);
    entry.timer.unref();
  }

  function start(file: string) {
    // A file is watched through its folder, as an editor that saves by replacing the file would end a file's own
    const folder = path.dirname(file);
    const name = path.basename(file);
    const watcher = watch(folder, (_event, changedName) => {
      const entry = watched.get(file);
      if (entry && (changedName === null || changedName === name)) {
        changed({
          file,
          entry
        });
      }
    });
    watcher.on("error", () => watched.delete(file));
    watcher.unref();
    return watcher;
  }

  return {
    /** A module read a file: an edit of it from now on runs the module again. */
    read({ module, file }: { module: string; file: string }) {
      const known = watched.get(file);
      if (known) {
        known.modules.add(module);
        return;
      }

      const entry: WatchedFile = {
        watcher: undefined,
        stamp: stampOf(file),
        modules: new Set([module]),
        timer: undefined
      };
      watched.set(file, entry);
      // Once the read's own stack has ended, or the watcher would be taken for the extension's and end with its code
      queueMicrotask(() => {
        try {
          entry.watcher = watched.get(file) === entry ? start(file) : undefined;
        } catch {
          // A folder that cannot be watched leaves the file as it was: nothing reads it again on an edit
        }
      });
    },
    /** A module's code was replaced: it reads again, and says which files it needs. */
    forget(module: string) {
      for (const [file, entry] of watched) {
        entry.modules.delete(module);

        if (entry.modules.size === 0) {
          clearTimeout(entry.timer);
          entry.watcher?.close();
          watched.delete(file);
        }
      }
    },
    close() {
      for (const entry of watched.values()) {
        clearTimeout(entry.timer);
        entry.watcher?.close();
      }

      watched.clear();
    },
    /** How many files are watched. */
    size: () => watched.size
  };
}
