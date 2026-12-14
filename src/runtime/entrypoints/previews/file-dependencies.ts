// The files the previews of open documents were drawn from, watched until the editor closes: a change of one asks for
// the documents that depend on it to be drawn again. One watcher serves a folder however many files and documents use it

import path from "node:path";

/** How long a burst of events of one file waits before the file is looked at once. */
const QUIET_MS = 100;
// A web worker has no `process`
const IS_CASE_INSENSITIVE = globalThis.process?.platform === "win32";

/** What is told of a watcher's events: the path of a file that changed, appeared or went. */
type Listener = (file: string) => void;

/** What the dependencies need from the platform, so they need no editor to run. */
export interface FilePorts {
  /** Watches the files of one folder, not its subfolders; the answer stops it. */
  watch(folder: string, listener: Listener): { dispose(): void };
  /** The size of a file, or `undefined` when it is not there. */
  sizeOf(file: string): Promise<number | undefined>;
}

function keyOf(file: string) {
  const resolved = path.resolve(file);
  return IS_CASE_INSENSITIVE ? resolved.toLowerCase() : resolved;
}

/**
 * Tracks which files each document's previews were made of. `set` replaces a document's files, `retain` drops the
 * documents no editor shows any more, and every watcher of a folder no document needs is closed.
 */
export function createFileDependencies<Document extends object>({
  ports,
  onChanged
}: {
  ports: FilePorts;
  /** Told of the documents whose files changed, after the burst ended. */
  onChanged(documents: ReadonlySet<Document>): void;
}) {
  const filesOf = new Map<Document, Set<string>>();
  const watchers = new Map<
    string,
    {
      watcher: { dispose(): void };
      count: number;
    }
  >();
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let isClosed = false;

  function foldersOf(keys: Iterable<string>) {
    return new Set([...keys].map(file => path.dirname(file)));
  }

  function release(keys: Set<string>) {
    for (const folder of foldersOf(keys)) {
      const held = watchers.get(folder);
      if (!held) {
        continue;
      }

      held.count -= 1;
      const isUnused = held.count <= 0;
      if (isUnused) {
        held.watcher.dispose();
        watchers.delete(folder);
      }
    }
  }

  async function flush() {
    timer = undefined;
    const changed = [...pending];
    pending.clear();
    const documents = new Set<Document>();
    for (const key of changed) {
      // A write that has not put anything in the file yet leaves the picture as it is, until its next event
      const isPartial = (await ports.sizeOf(key)) === 0;
      if (isPartial || isClosed) {
        continue;
      }

      for (const [document, files] of filesOf) {
        if (files.has(key)) {
          documents.add(document);
        }
      }
    }

    const isToTell = documents.size > 0 && !isClosed;
    if (isToTell) {
      onChanged(documents);
    }
  }

  function heard(file: string) {
    pending.add(keyOf(file));
    timer ??= setTimeout(() => {
      flush().catch(error => console.error("The previews' files could not be looked at", error));
    }, QUIET_MS);
    timer.unref();
  }

  return {
    /** The files a document's previews are made of now. */
    set({ document, files }: { document: Document; files: Iterable<string> }) {
      const next = new Set([...files].map(keyOf));
      const before = filesOf.get(document) ?? new Set<string>();
      for (const folder of foldersOf(next)) {
        const isKnown = [...before].some(file => path.dirname(file) === folder);
        const held = watchers.get(folder);
        if (held) {
          held.count += isKnown ? 0 : 1;
        } else {
          watchers.set(folder, {
            watcher: ports.watch(folder, heard),
            count: 1
          });
        }
      }

      release(new Set([...before].filter(file => !foldersOf(next).has(path.dirname(file)))));
      filesOf.set(document, next);
    },
    /** Forgets every document that is not in `shown`: its editor closed. */
    retain(shown: ReadonlySet<Document>) {
      for (const [document, files] of filesOf) {
        if (!shown.has(document)) {
          filesOf.delete(document);
          release(files);
        }
      }
    },
    /** How many folders are watched, how many files are tracked. */
    size() {
      return {
        folders: watchers.size,
        files: new Set([...filesOf.values()].flatMap(files => [...files])).size
      };
    },
    close() {
      isClosed = true;
      clearTimeout(timer);
      for (const { watcher } of watchers.values()) {
        watcher.dispose();
      }

      watchers.clear();
      filesOf.clear();
      pending.clear();
    }
  };
}
