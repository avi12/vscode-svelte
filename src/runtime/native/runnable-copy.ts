// A server runs from a copy of its binary: Windows locks a running executable, which would stop `cargo` from building
// the next one while `dev` serves

import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Windows gives each user a temporary folder of their own; elsewhere it is shared, so the folder is named after the user
const USER = process.getuid?.();
const FOLDER = path.join(tmpdir(), USER === undefined ? "vscode-svelte-servers" : `vscode-svelte-servers-${USER}`);
const OWNER_ONLY = 0o700;

/** Makes `folder` for this user alone, refusing one another user owns, whose binaries would run as this user. */
function ensureOwnFolder(folder: string) {
  mkdirSync(folder, {
    recursive: true,
    mode: OWNER_ONLY
  });
  const owner = statSync(folder).uid;
  if (USER !== undefined && owner !== USER) {
    throw new Error(`${folder} belongs to another user; remove it`);
  }
}

function removeUnlessRunning(file: string) {
  try {
    rmSync(file, { force: true });
  } catch {
    // A server runs it
  }
}

/** The copy of `binary` as it is now, made when missing; older copies nothing runs are removed. */
export function runnableCopy({
  binary,
  folder = FOLDER,
  rename = renameSync
}: {
  binary: string;
  folder?: string;
  rename?: typeof renameSync;
}) {
  const { size, mtimeMs } = statSync(binary);
  const { name, ext } = path.parse(binary);
  const copy = path.join(folder, `${name}-${Math.trunc(mtimeMs)}-${size}${ext}`);
  ensureOwnFolder(folder);

  if (existsSync(copy)) {
    return copy;
  }

  // The current copy's own half written files belong to a process making it now, so they stay
  const current = path.basename(copy);
  for (const other of readdirSync(folder)) {
    const isOlderCopy = other.startsWith(`${name}-`) && !other.startsWith(current);
    if (isOlderCopy) {
      removeUnlessRunning(path.join(folder, other));
    }
  }
  // Renamed into place, so no one runs a half written copy
  const partial = `${copy}.${process.pid}`;
  copyFileSync(binary, partial);
  try {
    rename(partial, copy);
  } catch (error) {
    // Another process made the same copy first and a server already runs it, which Windows will not replace
    removeUnlessRunning(partial);

    if (!existsSync(copy)) {
      throw error;
    }
  }
  return copy;
}
