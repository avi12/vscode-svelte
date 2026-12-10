// A page's file watcher: VS Code's, over its workspace folder, passing on only what lies below the watched path
import * as vscode from "vscode";
import type { Uri } from "vscode";

import { folderUri } from "#webview/window/host/files/files.ts";
import type { FileTarget } from "#webview/window/host/files/files.ts";
import { FileChangeType } from "#webview/window/schema/names.ts";

import { createBatcher } from "./batch.ts";

/**
 * Watches `target` and below. The pattern is the whole folder, never built from the page's path, whose characters a
 * glob would read; each change is matched against the path instead.
 */
export function watchFiles({ target, emit }: { target: FileTarget; emit(value: unknown): void }) {
  const folder = folderUri(target.folder);
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, "**"));
  const prefix = `${folder.path}/`;
  // A save is several events of one file, and a rename a deletion and a creation: the page hears each once, together
  const batcher = createBatcher({
    flush(events: unknown[]) {
      for (const event of events) {
        emit(event);
      }
    }
  });

  function report(type: (typeof FileChangeType)[keyof typeof FileChangeType]) {
    return ({ path }: Uri) => {
      const relative = path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
      const isBelow =
        relative !== undefined &&
        (target.path === "" || relative === target.path || relative.startsWith(`${target.path}/`));
      if (isBelow) {
        batcher.add({
          key: `${type}:${relative}`,
          event: {
            type,
            path: relative
          }
        });
      }
    };
  }

  const listeners = [
    watcher.onDidCreate(report(FileChangeType.Created)),
    watcher.onDidChange(report(FileChangeType.Changed)),
    watcher.onDidDelete(report(FileChangeType.Deleted))
  ];
  return vscode.Disposable.from(...listeners, watcher, batcher);
}
