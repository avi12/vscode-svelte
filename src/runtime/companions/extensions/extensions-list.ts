// VS Code's list of the extensions installed in the running window's profile, which it watches: an entry added or
// removed there takes effect without a reload.

import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { LIST_FILE } from "#runtime/companions/files.ts";
import { Route, RouteError } from "#runtime/companions/route-failure.ts";
import { codeOf, ErrorCode, messageOf } from "#runtime/shared/zod/errors.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

/** The folder of the profiles other than the default one, which the profile's global storage is under. */
const PROFILES_FOLDER = "profiles";
/** How long a lock may be held before its holder is taken to have ended, and how often it is asked for. */
const STALE_LOCK_MILLISECONDS = 5000;
const LOCK_POLL_MILLISECONDS = 25;
/** Windows refuses to replace a file while someone reads it, which VS Code does after each change. */
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const REPLACE_ATTEMPTS = 80;

/** Where the list is: beside the installed extensions for the default profile, else in the profile's folder. */
export function listFile({ extensionPath, globalStoragePath }: { extensionPath: string; globalStoragePath: string }) {
  // <user data>/User/profiles/<profile>/globalStorage/<extension>
  const profile = path.dirname(path.dirname(globalStoragePath));
  const isProfile = path.basename(path.dirname(profile)) === PROFILES_FOLDER;
  return path.join(isProfile ? profile : path.dirname(extensionPath), LIST_FILE);
}

/** One installed extension, as VS Code's extensions list file records it. */
export interface Entry {
  identifier: { id: string };
  location?: { path?: string };
}

/** An entry is rewritten whole, so only what is read of it is checked. */
const isEntry = lazyGuard(z => z.looseObject({ identifier: z.looseObject({ id: z.string() }) }));

/**
 * The entries now.
 * @throws When it is not the list this knows.
 */
export async function readList(file: string) {
  let list: unknown;
  try {
    list = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new RouteError(Route.CONTRIBUTIONS, `cannot read ${file}: ${messageOf(error)}`);
  }

  const parsed: unknown = list;
  const isList = Array.isArray(parsed) && parsed.every(isEntry);
  if (!isList) {
    throw new RouteError(Route.CONTRIBUTIONS, `${file} is not a list of extensions`);
  }

  return parsed;
}

/**
 * Runs `task` while no other loader changes the list: each extension developed at once, in each window, has one.
 */
async function locked({ file, task }: { file: string; task: () => Promise<void> }) {
  const lock = `${file}.vscode-svelte-lock`;
  for (;;) {
    try {
      await writeFile(lock, "", { flag: "wx" });
      break;
    } catch (error) {
      if (codeOf(error) !== ErrorCode.EXISTS) {
        throw error;
      }
    }

    const held = await stat(lock).catch(() => undefined);
    if (held && Date.now() - held.mtimeMs > STALE_LOCK_MILLISECONDS) {
      await rm(lock, { force: true });
    }

    await delay(LOCK_POLL_MILLISECONDS);
  }

  try {
    await task();
  } finally {
    await rm(lock, { force: true });
  }
}

async function replace({ from, to }: { from: string; to: string }) {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const isGivenUp = attempt === REPLACE_ATTEMPTS || !BUSY_CODES.has(codeOf(error) ?? "");
      if (isGivenUp) {
        await rm(from, { force: true });
        throw error;
      }
    }

    await delay(LOCK_POLL_MILLISECONDS);
  }
}

/** Replaces the list whole, so VS Code never reads half of it; writes nothing when `change` changes nothing. */
export function changeList({ file, change }: { file: string; change: (list: Entry[]) => Entry[] }) {
  return locked({
    file,
    async task() {
      const list = await readList(file);
      const next = JSON.stringify(change(list));
      if (next === JSON.stringify(list)) {
        return;
      }

      const partial = `${file}.vscode-svelte-${process.pid}`;
      await writeFile(partial, next);
      await replace({
        from: partial,
        to: file
      });
    }
  });
}
