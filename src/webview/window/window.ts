// `vscode-svelte/window`: VS Code's native UI, called from a webview page, under the names of VS Code's own
// namespaces. The host answers for the pages `showPage` shows, and only what its `allow` names
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

import { requestHost } from "./client.ts";
import { messageFunction } from "./messages.ts";
import { withProgress } from "./progress.ts";
import { showQuickPick } from "./quick-pick.ts";
import { WINDOW_METHOD } from "./schema/names.ts";
import { uiKindSchema } from "./schema/workspace.ts";
import { editorWindow } from "./workspace/editor.ts";

export type { MessageItem, MessageOptions } from "./messages.ts";
export type { CancellationToken, Progress, ProgressOptions } from "./progress.ts";
export type { QuickPickItem, QuickPickOptions } from "./quick-pick.ts";
export { ColorThemeKind, ConfigurationTarget, FileChangeType, FileType } from "./schema/names.ts";
export { ProgressLocation, QuickPickItemKind, UIKind } from "./schema/names.ts";
export type { ColorTheme, ConfigurationChange, FileChange, FileStat, Position, Range } from "./schema/workspace.ts";
export type { TextEditor, WorkspaceFolder } from "./schema/workspace.ts";
export type { ShowTextDocumentOptions, WorkspaceFolderPickOptions } from "./workspace/editor.ts";
export type { Subscription } from "./workspace/events.ts";
export { workspace } from "./workspace/workspace.ts";
export type { FolderOptions } from "./workspace/workspace.ts";

/** VS Code's `InputBoxOptions`, without `validateInput`: check the answer and ask again instead. */
export interface InputBoxOptions {
  title?: string;
  value?: string;
  valueSelection?: [number, number];
  prompt?: string;
  placeHolder?: string;
  password?: boolean;
  ignoreFocusOut?: boolean;
}

/** VS Code's `SaveDialogOptions`, with URIs as strings. */
export interface SaveDialogOptions {
  defaultUri?: string;
  saveLabel?: string;
  filters?: Record<string, string[]>;
  title?: string;
}

/** VS Code's `OpenDialogOptions`, with URIs as strings. */
export interface OpenDialogOptions {
  defaultUri?: string;
  openLabel?: string;
  canSelectFiles?: boolean;
  canSelectFolders?: boolean;
  canSelectMany?: boolean;
  filters?: Record<string, string[]>;
  title?: string;
}

const isText = createGuard(z.string());
const isOptionalText = createGuard(z.optional(z.string()));
const isOptionalTexts = createGuard(z.optional(z.array(z.string())));
const isBoolean = createGuard(z.boolean());
const isNothing = createGuard(z.undefined());
const isAnything = createGuard(z.unknown());
const isUiKind = createGuard(uiKindSchema);

/** Asks the host for a value of `env` that takes no arguments. */
function envValue<Answer>({
  method,
  isAnswer
}: {
  method: typeof WINDOW_METHOD.LANGUAGE | typeof WINDOW_METHOD.APP_NAME | typeof WINDOW_METHOD.UI_KIND;
  isAnswer: (value: unknown) => value is Answer;
}) {
  return requestHost({
    call: {
      method,
      args: {}
    },
    isAnswer
  });
}

/** VS Code's `window` namespace, as far as a page may use it. */
export const window = {
  showQuickPick,
  showInputBox(options: InputBoxOptions = {}) {
    return requestHost({
      call: {
        method: WINDOW_METHOD.SHOW_INPUT_BOX,
        args: {
          options
        }
      },
      isAnswer: isOptionalText
    });
  },
  showInformationMessage: messageFunction(WINDOW_METHOD.SHOW_INFORMATION_MESSAGE),
  showWarningMessage: messageFunction(WINDOW_METHOD.SHOW_WARNING_MESSAGE),
  showErrorMessage: messageFunction(WINDOW_METHOD.SHOW_ERROR_MESSAGE),
  /** Resolves with the chosen URIs as strings. */
  showOpenDialog(options: OpenDialogOptions = {}) {
    return requestHost({
      call: {
        method: WINDOW_METHOD.SHOW_OPEN_DIALOG,
        args: {
          options
        }
      },
      isAnswer: isOptionalTexts
    });
  },
  /** Resolves with the chosen URI as a string. */
  showSaveDialog(options: SaveDialogOptions = {}) {
    return requestHost({
      call: {
        method: WINDOW_METHOD.SHOW_SAVE_DIALOG,
        args: {
          options
        }
      },
      isAnswer: isOptionalText
    });
  },
  withProgress,
  ...editorWindow
};

/** VS Code's `env` namespace, as far as a page may use it; its values are asked for, so each is a function. */
export const env = {
  /** The display language, such as `en` or `de`. */
  language: () =>
    envValue({
      method: WINDOW_METHOD.LANGUAGE,
      isAnswer: isText
    }),
  /** The application's name, such as `Visual Studio Code`. */
  appName: () =>
    envValue({
      method: WINDOW_METHOD.APP_NAME,
      isAnswer: isText
    }),
  /** Whether VS Code runs on the desktop or in a browser, as a `UIKind`. */
  uiKind: () =>
    envValue({
      method: WINDOW_METHOD.UI_KIND,
      isAnswer: isUiKind
    }),
  clipboard: {
    readText() {
      return requestHost({
        call: {
          method: WINDOW_METHOD.READ_CLIPBOARD,
          args: {}
        },
        isAnswer: isText
      });
    },
    async writeText(value: string) {
      await requestHost({
        call: {
          method: WINDOW_METHOD.WRITE_CLIPBOARD,
          args: {
            value
          }
        },
        isAnswer: isNothing
      });
    }
  },
  /** Opens a URI, given as a string, with the schemes the host allows. */
  openExternal(target: string) {
    return requestHost({
      call: {
        method: WINDOW_METHOD.OPEN_EXTERNAL,
        args: {
          target
        }
      },
      isAnswer: isBoolean
    });
  }
};

/** VS Code's `commands` namespace, as far as a page may use it. */
export const commands = {
  /** Runs an allowed command; the result is untrusted data, so check it before use. */
  executeCommand(command: string, ...rest: unknown[]) {
    return requestHost({
      call: {
        method: WINDOW_METHOD.EXECUTE_COMMAND,
        args: {
          command,
          rest
        }
      },
      isAnswer: isAnything
    });
  }
};
