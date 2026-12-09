import * as z from "zod/mini";

// `workspace.fs` as the file handles' view of files, over the page's port
import { createGuard } from "#lib/zod-guard.ts";
import type { HostFiles } from "#web/core/host.ts";
import { FileTypeBit, ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

const isBytes = createGuard(z.instanceof(Uint8Array));
const isStat = createGuard(
  z.object({
    type: z.number(),
    mtime: z.number()
  })
);
const isEntries = createGuard(z.array(z.tuple([z.string(), z.number()])));
const NOT_FOUND = new Set(["FileNotFound", "EntryNotFound"]);

function expected(member: string): never {
  throw new TypeError(`The host answered ${member} with something else`);
}

/** The handles' files over `workspace.fs`; a missing file's `stat` is `undefined`, as the handles expect. */
export function createFiles(port: ParityPort) {
  return {
    async read(url) {
      const bytes = await port.call(ParityMember.FS_READ_FILE, [url]);
      return isBytes(bytes) ? bytes : expected(ParityMember.FS_READ_FILE);
    },
    async write({ url, data }) {
      await port.call(ParityMember.FS_WRITE_FILE, [url, data]);
    },
    async stat(url) {
      try {
        const stat = await port.call(ParityMember.FS_STAT, [url]);
        return isStat(stat)
          ? {
              isDirectory: (stat.type & FileTypeBit.DIRECTORY) !== 0,
              mtime: stat.mtime
            }
          : expected(ParityMember.FS_STAT);
      } catch (error) {
        if (error instanceof Error && NOT_FOUND.has(error.name)) {
          return undefined;
        }

        throw error;
      }
    },
    async list(url) {
      const entries = await port.call(ParityMember.FS_READ_DIRECTORY, [url]);
      return isEntries(entries)
        ? entries.map(([name, type]) => ({
            name,
            isDirectory: (type & FileTypeBit.DIRECTORY) !== 0
          }))
        : expected(ParityMember.FS_READ_DIRECTORY);
    },
    async makeDirectory(url) {
      await port.call(ParityMember.FS_CREATE_DIRECTORY, [url]);
    },
    async remove({ url, isRecursive }) {
      await port.call(ParityMember.FS_DELETE, [url, { recursive: isRecursive }]);
    },
    join: ({ url, name }) => `${url.replace(/\/$/, "")}/${encodeURIComponent(name)}`
  } satisfies HostFiles;
}
