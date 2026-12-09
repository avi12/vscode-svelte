// The only way from a page's path to a file: inside a workspace folder, through no symbolic link
import * as vscode from "vscode";
import type { FileStat, Uri } from "vscode";

import { FileType } from "#webview/window/schema/names.ts";

/** The largest file a page is sent (2 MiB); a message holds it whole. */
const MAX_FILE_BYTES = 2_097_152;

/** A path a page named, validated by the path schema. */
export interface FileTarget {
  path: string;
  folder?: string | undefined;
}

/** The workspace folder named `name`, the first when omitted. */
export function folderUri(name: string | undefined) {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const found = name === undefined ? folders[0] : folders.find(folder => folder.name === name);
  if (found === undefined) {
    throw new Error("No such workspace folder is open");
  }

  return found.uri;
}

/** What was being done to a path; the value is the word an error uses. */
const FileVerb = {
  READ: "read",
  WRITE: "write"
} as const;

/** VS Code's own errors name absolute paths, which the page is not told. */
async function attempt<Result>({
  path,
  task,
  verb = FileVerb.READ
}: {
  path: string;
  task: () => PromiseLike<Result>;
  verb?: (typeof FileVerb)[keyof typeof FileVerb];
}) {
  try {
    return await task();
  } catch (error) {
    console.warn(`A page's path "${path}" could not be ${verb === FileVerb.READ ? "read" : "written"}`, error);
    throw new Error(`Cannot ${verb} "${path}"`);
  }
}

/** The URI of `target` and what is there, refusing a link anywhere below the workspace folder: it may lead out. */
export async function locate({ path, folder }: FileTarget) {
  let uri: Uri = folderUri(folder);
  let stat: FileStat | undefined;
  for (const name of path === "" ? [] : path.split("/")) {
    const next = vscode.Uri.joinPath(uri, name);
    stat = await attempt({
      path,
      task: () => vscode.workspace.fs.stat(next)
    });

    if ((stat.type & FileType.SymbolicLink) !== 0) {
      throw new Error(`"${path}" goes through a symbolic link`);
    }

    uri = next;
  }

  return {
    uri,
    stat
  };
}

/** {@link locate}, for what must be a file. */
export async function locateFile(target: FileTarget) {
  const { uri, stat } = await locate(target);
  if (stat?.type !== FileType.File) {
    throw new Error(`"${target.path}" is not a file`);
  }

  return {
    uri,
    size: stat.size
  };
}

/** The file's text, read as UTF-8. */
export async function readTextFile(target: FileTarget) {
  const { uri, size } = await locateFile(target);
  if (size > MAX_FILE_BYTES) {
    throw new Error(`"${target.path}" is larger than ${MAX_FILE_BYTES} bytes`);
  }

  const bytes = await attempt({
    path: target.path,
    task: () => vscode.workspace.fs.readFile(uri)
  });
  return new TextDecoder().decode(bytes);
}

/** Each entry's name and type. */
export async function readDirectory(target: FileTarget) {
  const { uri } = await locate(target);
  return attempt({
    path: target.path,
    task: () => vscode.workspace.fs.readDirectory(uri)
  });
}

/** What is at `target`: its type, size and times, and no URI. */
export async function statTarget(target: FileTarget) {
  const { uri, stat } = await locate(target);
  const { type, size, ctime, mtime } =
    stat ??
    (await attempt({
      path: target.path,
      task: () => vscode.workspace.fs.stat(uri)
    }));
  return {
    type,
    size,
    ctime,
    mtime
  };
}

/** Whether something is at `uri`; a failed stat means nothing is. */
async function existing(uri: Uri) {
  try {
    return await vscode.workspace.fs.stat(uri);
  } catch {
    return undefined;
  }
}

/** Creates or overwrites the file with `content` as UTF-8, in a folder reached through no symbolic link. */
export async function writeTextFile({ content, ...target }: FileTarget & { content: string }) {
  const names = target.path.split("/");
  const name = names.pop();
  if (target.path === "" || name === undefined) {
    throw new Error("The workspace folder is not a file");
  }

  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error(`"${target.path}" would be larger than ${MAX_FILE_BYTES} bytes`);
  }

  // The folders that are there are checked for links; VS Code creates the rest, as its own `writeFile` does
  let folder = folderUri(target.folder);
  let depth = 0;
  for (const part of names) {
    const next = vscode.Uri.joinPath(folder, part);
    const found = await existing(next);
    if (found === undefined) {
      break;
    }

    if ((found.type & FileType.SymbolicLink) !== 0) {
      throw new Error(`"${target.path}" goes through a symbolic link`);
    }

    if (found.type !== FileType.Directory) {
      throw new Error(`"${names.join("/")}" is not a folder`);
    }

    folder = next;
    depth += 1;
  }

  const missing = names.slice(depth);
  const uri = vscode.Uri.joinPath(folder, ...missing, name);
  const stat = missing.length > 0 ? undefined : await existing(uri);
  if (stat !== undefined && stat.type !== FileType.File) {
    throw new Error(`"${target.path}" is not a file`);
  }

  await attempt({
    path: target.path,
    task: () => vscode.workspace.fs.writeFile(uri, bytes),
    verb: FileVerb.WRITE
  });
}
