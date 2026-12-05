// VS Code's `workspace` namespace, as far as a page may use it
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { requestHost } from "#webview/window/client.ts";
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";
import { configurationChangeSchema, directoryEntriesSchema } from "#webview/window/schema/workspace.ts";
import type { ConfigurationChange } from "#webview/window/schema/workspace.ts";

import { subscribe } from "./events.ts";

/** Which workspace folder a path is relative to, by its name; the first when omitted. */
export interface FolderOptions {
  folder?: string;
}

const isText = createGuard(z.string());
const isEntries = createGuard(directoryEntriesSchema);
const isAnything = createGuard(z.unknown());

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
      }
    };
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
    }
  }
};
