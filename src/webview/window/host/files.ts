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

function folderUri(name: string | undefined) {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const found = name === undefined ? folders[0] : folders.find(folder => folder.name === name);
  if (found === undefined) {
    throw new Error("No such workspace folder is open");
  }

  return found.uri;
}

/** VS Code's own errors name absolute paths, which the page is not told. */
async function attempt<Result>({ path, task }: { path: string; task: () => PromiseLike<Result> }) {
  try {
    return await task();
  } catch (error) {
    console.warn(`A page's path "${path}" could not be read`, error);
    throw new Error(`Cannot read "${path}"`);
  }
}

/** The URI of `target` and what is there, refusing a link anywhere below the workspace folder: it may lead out. */
async function locate({ path, folder }: FileTarget) {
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
