// The page's writes beyond a file's text: folders, deletes, moves and copies, each inside one workspace folder
import * as vscode from "vscode";
import type { Uri } from "vscode";

import { FileType } from "#webview/window/schema/names.ts";

import { locate } from "./files.ts";
import type { FileTarget } from "./files.ts";

/** The folder of `path` (located, so no link leads out of it) and the new name inside it. */
async function parentOf({ path, folder }: FileTarget) {
  const names = path.split("/");
  const name = names.pop();
  if (path === "" || name === undefined) {
    throw new Error("The workspace folder cannot be changed");
  }

  const { uri, stat } = await locate({
    path: names.join("/"),
    folder
  });
  if (stat !== undefined && stat.type !== FileType.Directory) {
    throw new Error(`"${names.join("/")}" is not a folder`);
  }

  return vscode.Uri.joinPath(uri, name);
}

/** The error VS Code raises names an absolute path, which the page is not told. */
async function perform({ path, task }: { path: string; task: () => PromiseLike<void> }) {
  try {
    await task();
  } catch (error) {
    console.warn(`A page's change of "${path}" failed`, error);
    throw new Error(`Cannot change "${path}"`);
  }
}

/** Creates a folder whose parent is there. */
export async function createDirectory(target: FileTarget) {
  const uri = await parentOf(target);
  await perform({
    path: target.path,
    task: () => vscode.workspace.fs.createDirectory(uri)
  });
}

/** Moves a file or folder to the trash; a folder with content needs `recursive`. */
export async function deleteTarget({ recursive, ...target }: FileTarget & { recursive?: boolean | undefined }) {
  if (target.path === "") {
    throw new Error("The workspace folder cannot be deleted");
  }

  const { uri } = await locate(target);
  await perform({
    path: target.path,
    task: () =>
      vscode.workspace.fs.delete(uri, {
        recursive: recursive === true,
        useTrash: true
      })
  });
}

type TransferTarget = FileTarget & {
  to: string;
  overwrite?: boolean | undefined;
};

/** The source and the destination of a transfer, both inside the folder and through no link. */
async function endsOf({ to, overwrite, ...source }: TransferTarget) {
  if (source.path === "") {
    throw new Error("The workspace folder cannot be moved");
  }

  const { uri } = await locate(source);
  const destination: Uri = await parentOf({
    path: to,
    folder: source.folder
  });
  return {
    uri,
    destination,
    options: {
      overwrite: overwrite === true
    }
  };
}

/** Moves `path` to `to`. */
export async function renameTarget(target: TransferTarget) {
  const { uri, destination, options } = await endsOf(target);
  await perform({
    path: target.path,
    task: () => vscode.workspace.fs.rename(uri, destination, options)
  });
}

/** Copies `path` to `to`. */
export async function copyTarget(target: TransferTarget) {
  const { uri, destination, options } = await endsOf(target);
  await perform({
    path: target.path,
    task: () => vscode.workspace.fs.copy(uri, destination, options)
  });
}
