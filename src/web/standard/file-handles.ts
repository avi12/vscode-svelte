// The File System Access handles over `workspace.fs`, so they work on remote files too
import type { HostFiles } from "#web/core/host.ts";

const HandleKind = {
  FILE: "file",
  DIRECTORY: "directory"
} as const;

/** The commands of the web's `WriteParams`. */
const WriteCommand = {
  WRITE: "write",
  SEEK: "seek",
  TRUNCATE: "truncate"
} as const;

/** What can be written as bytes. */
type Writable = string | Blob | ArrayBuffer | ArrayBufferView<ArrayBuffer>;

/** The web's `FileSystemWriteChunkType`. */
type WriteChunk =
  | Writable
  | {
      type: typeof WriteCommand.WRITE;
      data: Writable;
      position?: number;
    }
  | {
      type: typeof WriteCommand.SEEK;
      position: number;
    }
  | {
      type: typeof WriteCommand.TRUNCATE;
      size: number;
    };

function isCommand(chunk: WriteChunk): chunk is Exclude<Extract<WriteChunk, { type: string }>, Blob> {
  return typeof chunk === "object" && "type" in chunk && !(chunk instanceof Blob);
}

function fail({ name, message }: { name: string; message: string }): never {
  throw new DOMException(message, name);
}

function assertName(name: string) {
  if (name === "" || name === "." || name === ".." || /[/\\]/.test(name)) {
    throw new TypeError("Name is not allowed.");
  }
}

async function bytesOf(data: Writable) {
  return new Uint8Array(await new Blob([data]).arrayBuffer());
}

/** Writes are held in memory and reach the file on `close`. */
export async function createWritable({
  initial,
  commit
}: {
  initial: Uint8Array;
  commit: (data: Uint8Array) => PromiseLike<void>;
}) {
  let content = new Uint8Array(initial);
  let position = 0;
  let isClosed = false;
  /** Settles when every operation asked for so far has: each runs after the one before, as in a stream. */
  let settled: Promise<unknown> = Promise.resolve();

  function enqueue(task: () => unknown) {
    const done = settled.then(task);
    settled = done.catch(() => undefined);
    return done;
  }

  function assertOpen() {
    if (isClosed) {
      throw new TypeError("The stream is closed.");
    }
  }

  function resize(size: number) {
    const next = new Uint8Array(size);
    next.set(content.subarray(0, size));
    content = next;
  }

  /** Writes at `at`, or where the cursor is, and leaves the cursor after the bytes. */
  async function writeBytes({ data, at }: { data: Writable; at?: number | undefined }) {
    const bytes = await bytesOf(data);
    position = at ?? position;

    if (position + bytes.length > content.length) {
      resize(position + bytes.length);
    }

    content.set(bytes, position);
    position += bytes.length;
  }

  async function apply(chunk: WriteChunk) {
    if (!isCommand(chunk)) {
      await writeBytes({ data: chunk });
      return;
    }

    if (chunk.type === WriteCommand.SEEK) {
      ({ position } = chunk);
      return;
    }

    if (chunk.type === WriteCommand.TRUNCATE) {
      resize(chunk.size);
      position = Math.min(position, chunk.size);
      return;
    }

    await writeBytes({
      data: chunk.data,
      at: chunk.position
    });
  }

  async function write(chunk: WriteChunk) {
    assertOpen();
    await enqueue(() => apply(chunk));
  }

  return {
    write,
    seek: (to: number) =>
      write({
        type: WriteCommand.SEEK,
        position: to
      }),
    truncate: (size: number) =>
      write({
        type: WriteCommand.TRUNCATE,
        size
      }),
    async close() {
      assertOpen();
      isClosed = true;
      await enqueue(() => commit(content));
    },
    async abort() {
      isClosed = true;
    }
  };
}

/** A `FileSystemFileHandle` of the file at `url`. */
export function fileHandle({ files, url, name }: { files: HostFiles; url: string; name: string }) {
  return {
    kind: HandleKind.FILE,
    name,
    url,
    async getFile() {
      const stat =
        (await files.stat(url)) ??
        fail({
          name: "NotFoundError",
          message: `${name} is not there`
        });
      return new File([new Uint8Array(await files.read(url))], name, { lastModified: stat.mtime });
    },
    async createWritable(options: { keepExistingData?: boolean } = {}) {
      return createWritable({
        initial: options.keepExistingData ? await files.read(url) : new Uint8Array(),
        commit: data =>
          files.write({
            url,
            data
          })
      });
    },
    async isSameEntry(other: { url?: string }) {
      return other.url === url;
    }
  };
}

/** The handle of a file. */
type FileHandle = ReturnType<typeof fileHandle>;

/** The entries being made now: a second maker would empty what the first one's caller writes. */
const creating = new Map<string, Promise<void>>();

function createOnce({ key, create }: { key: string; create: () => Promise<void> }) {
  const running = creating.get(key) ?? create().finally(() => creating.delete(key));
  creating.set(key, running);
  return running;
}

/** A `FileSystemDirectoryHandle` of the folder at `url`. */
export function directoryHandle({ files, url, name }: { files: HostFiles; url: string; name: string }) {
  /** The entry `child`, made when absent and `create` says so. */
  async function child({
    entry,
    isDirectory,
    isCreating
  }: {
    entry: string;
    isDirectory: boolean;
    isCreating: boolean;
  }) {
    assertName(entry);
    const target = files.join({
      url,
      name: entry
    });
    /** Refuses an entry of the other kind, and makes an absent one when asked to. */
    async function ensure() {
      const stat = await files.stat(target);
      if (stat !== undefined && stat.isDirectory !== isDirectory) {
        fail({
          name: "TypeMismatchError",
          message: `${entry} is of the other kind`
        });
      }

      if (stat === undefined) {
        if (!isCreating) {
          fail({
            name: "NotFoundError",
            message: `${entry} is not there`
          });
        }

        await (isDirectory
          ? files.makeDirectory(target)
          : files.write({
              url: target,
              data: new Uint8Array()
            }));
      }
    }

    if (isCreating) {
      await createOnce({
        key: `${isDirectory} ${target}`,
        create: ensure
      });
    } else {
      await ensure();
    }

    return {
      files,
      url: target,
      name: entry
    };
  }

  async function* entries() {
    for (const entry of await files.list(url)) {
      const parts = {
        files,
        url: files.join({
          url,
          name: entry.name
        }),
        name: entry.name
      };
      const handle: FileHandle | DirectoryHandle = entry.isDirectory ? directoryHandle(parts) : fileHandle(parts);
      const pair: [string, FileHandle | DirectoryHandle] = [entry.name, handle];
      yield pair;
    }
  }

  const directory: DirectoryHandle = {
    kind: HandleKind.DIRECTORY,
    name,
    url,
    entries,
    [Symbol.asyncIterator]: entries,
    async *keys() {
      for await (const [key] of entries()) {
        yield key;
      }
    },
    async *values() {
      for await (const [, value] of entries()) {
        yield value;
      }
    },
    // Positional, as the web's are
    async getFileHandle(...[entry, options]: [name: string, options?: { create?: boolean }]) {
      return fileHandle(
        await child({
          entry,
          isDirectory: false,
          isCreating: options?.create ?? false
        })
      );
    },
    async getDirectoryHandle(...[entry, options]: [name: string, options?: { create?: boolean }]) {
      return directoryHandle(
        await child({
          entry,
          isDirectory: true,
          isCreating: options?.create ?? false
        })
      );
    },
    async removeEntry(...[entry, options]: [name: string, options?: { recursive?: boolean }]) {
      assertName(entry);
      const target = files.join({
        url,
        name: entry
      });
      if ((await files.stat(target)) === undefined) {
        fail({
          name: "NotFoundError",
          message: `${entry} is not there`
        });
      }

      await files.remove({
        url: target,
        isRecursive: options?.recursive ?? false
      });
    },
    async isSameEntry(other: { url?: string }) {
      return other.url === url;
    }
  };
  return directory;
}

/** The handle of a folder. */
interface DirectoryHandle {
  kind: typeof HandleKind.DIRECTORY;
  name: string;
  url: string;
  entries(): AsyncGenerator<[string, FileHandle | DirectoryHandle]>;
  keys(): AsyncGenerator<string>;
  values(): AsyncGenerator<FileHandle | DirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  isSameEntry(other: { url?: string }): Promise<boolean>;
  [Symbol.asyncIterator](): AsyncGenerator<[string, FileHandle | DirectoryHandle]>;
}
