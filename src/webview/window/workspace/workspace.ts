// VS Code's `workspace` namespace, as far as a page may use it
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { requestHost } from "#webview/window/client.ts";
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";
import type { ConfigurationTarget } from "#webview/window/schema/names.ts";
import { configurationChangeSchema, directoryEntriesSchema } from "#webview/window/schema/workspace.ts";
import { fileChangeSchema, fileStatSchema } from "#webview/window/schema/workspace.ts";
import type { ConfigurationChange, FileChange } from "#webview/window/schema/workspace.ts";

import { subscribe } from "./events.ts";

/** Which workspace folder a path is relative to, by its name; the first when omitted. */
export interface FolderOptions {
  folder?: string;
}

const isText = createGuard(z.string());
const isEntries = createGuard(directoryEntriesSchema);
const isAnything = createGuard(z.unknown());
const isStat = createGuard(fileStatSchema);
const isNothing = createGuard(z.undefined());

/** One of the calls that change files and answer nothing. */
async function changeFiles(request: Parameters<typeof requestHost>[0]["call"]) {
  await requestHost({
    call: request,
    isAnswer: isNothing
  });
}

/** Paths are relative to a workspace folder, `/` separated; the host reads only what its `allow.files` covers. */
export const workspace = {
  /** Reads settings of `section`, as far as the host's `allow.configuration` covers them. */
  getConfiguration(section?: string) {
    return {
      /** The value is untrusted data, so check it before use. */
      get(key: string) {
        return requestHost({
          call: {
            method: WINDOW_METHOD.GET_CONFIGURATION,
            args: {
              setting: section === undefined ? key : `${section}.${key}`
            }
          },
          isAnswer: isAnything
        });
      },
      /** Writes a setting the host's `allow.writableConfiguration` covers; `undefined` removes it. */
      async update(
        key: string,
        value: unknown,
        target?: (typeof ConfigurationTarget)[keyof typeof ConfigurationTarget]
      ) {
        await requestHost({
          call: {
            method: WINDOW_METHOD.UPDATE_CONFIGURATION,
            args: {
              setting: section === undefined ? key : `${section}.${key}`,
              value,
              ...(target === undefined ? {} : { target })
            }
          },
          isAnswer: isNothing
        });
      }
    };
  },
  /** Calls `listener` when something at or below `path` is created, changed or deleted. */
  createFileSystemWatcher(path: string, listener: (change: FileChange) => void, options: FolderOptions = {}) {
    return subscribe({
      subscription: {
        ...options,
        event: WINDOW_EVENT.WATCH_FILES,
        path
      },
      schema: fileChangeSchema,
      listener
    });
  },
  /** Calls `listener` when one of `settings`, given by their full ids, changes. */
  onDidChangeConfiguration(settings: string[], listener: (change: ConfigurationChange) => void) {
    return subscribe({
      subscription: {
        event: WINDOW_EVENT.CHANGE_CONFIGURATION,
        settings
      },
      schema: configurationChangeSchema,
      listener
    });
  },
  fs: {
    /** The file's text, read as UTF-8. */
    readFile(path: string, options: FolderOptions = {}) {
      return requestHost({
        call: {
          method: WINDOW_METHOD.READ_FILE,
          args: {
            ...options,
            path
          }
        },
        isAnswer: isText
      });
    },
    /** Each entry's name and `FileType`; `""` lists the workspace folder itself. */
    readDirectory(path: string, options: FolderOptions = {}) {
      return requestHost({
        call: {
          method: WINDOW_METHOD.READ_DIRECTORY,
          args: {
            ...options,
            path
          }
        },
        isAnswer: isEntries
      });
    },
    /** The type, size and times of what is at `path`. */
    stat(path: string, options: FolderOptions = {}) {
      return requestHost({
        call: {
          method: WINDOW_METHOD.STAT,
          args: {
            ...options,
            path
          }
        },
        isAnswer: isStat
      });
    },
    /** Creates or overwrites a file the host's `allow.writableFiles` covers, writing `content` as UTF-8. */
    async writeFile(path: string, content: string, options: FolderOptions = {}) {
      await requestHost({
        call: {
          method: WINDOW_METHOD.WRITE_FILE,
          args: {
            ...options,
            path,
            content
          }
        },
        isAnswer: isNothing
      });
    },
    /** Creates a folder in an existing one the host's `allow.writableFiles` covers. */
    createDirectory(path: string, options: FolderOptions = {}) {
      return changeFiles({
        method: WINDOW_METHOD.CREATE_DIRECTORY,
        args: {
          ...options,
          path
        }
      });
    },
    /** Moves a file or folder to the trash; `recursive` is needed for a folder with content. */
    delete(path: string, options: FolderOptions & { recursive?: boolean } = {}) {
      return changeFiles({
        method: WINDOW_METHOD.DELETE,
        args: {
          ...options,
          path
        }
      });
    },
    /** Moves `path` to `to`, both covered by `allow.writableFiles`. */
    rename(path: string, to: string, options: FolderOptions & { overwrite?: boolean } = {}) {
      return changeFiles({
        method: WINDOW_METHOD.RENAME,
        args: {
          ...options,
          path,
          to
        }
      });
    },
    /** Copies `path` to `to`, both covered by `allow.writableFiles`. */
    copy(path: string, to: string, options: FolderOptions & { overwrite?: boolean } = {}) {
      return changeFiles({
        method: WINDOW_METHOD.COPY,
        args: {
          ...options,
          path,
          to
        }
      });
    }
  }
};
