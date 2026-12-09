// A host in memory for the parity layer: answers by member, records calls, and pushes events
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

type Answer = (args: readonly unknown[]) => unknown;

/** A port answering `answers` by member; any member not listed rejects. */
export function createFakePort(answers: Partial<Record<string, Answer>> = {}) {
  const calls: {
    member: string;
    args: readonly unknown[];
  }[] = [];
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const port: ParityPort = {
    async call(member, args) {
      calls.push({
        member,
        args
      });
      const answer = answers[member];
      if (answer === undefined) {
        throw new Error(`No answer for ${member}`);
      }

      return answer(args);
    },
    subscribe(member, listener) {
      const set = listeners.get(member) ?? new Set();
      listeners.set(member, set);
      set.add(listener);
      return () => set.delete(listener);
    }
  };
  return {
    port,
    calls,
    emit(member: string, value: unknown) {
      for (const listener of listeners.get(member) ?? []) {
        listener(value);
      }
    },
    listenerCount: (member: string) => listeners.get(member)?.size ?? 0
  };
}

/** `workspace.fs` over a map: a folder is `null`. Missing files reject as VS Code's `FileNotFound`. */
export function createFakeFs(files: Map<string, Uint8Array | null>) {
  const fileBit = 1;
  const directoryBit = 2;
  function notFound() {
    return Object.assign(new Error("not found"), { name: "FileNotFound" });
  }

  return {
    [ParityMember.FS_READ_FILE]: ([url]: readonly unknown[]) => files.get(String(url)) ?? Promise.reject(notFound()),
    [ParityMember.FS_WRITE_FILE]([url, data]: readonly unknown[]) {
      files.set(String(url), data instanceof Uint8Array ? data : new Uint8Array());
    },
    [ParityMember.FS_STAT]([url]: readonly unknown[]) {
      const entry = files.get(String(url));
      return entry === undefined
        ? Promise.reject(notFound())
        : {
            type: entry === null ? directoryBit : fileBit,
            mtime: 1
          };
    },
    [ParityMember.FS_READ_DIRECTORY]([url]: readonly unknown[]) {
      const prefix = `${String(url)}/`;
      return [...files]
        .filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
        .map(([key, value]) => [decodeURIComponent(key.slice(prefix.length)), value === null ? directoryBit : fileBit]);
    },
    [ParityMember.FS_CREATE_DIRECTORY]([url]: readonly unknown[]) {
      files.set(String(url), null);
    },
    [ParityMember.FS_DELETE]([url]: readonly unknown[]) {
      files.delete(String(url));
    }
  };
}
