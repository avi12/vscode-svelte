// What `vscode-svelte/window` adds to VS Code's `window` namespace: the editors and the theme
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { requestHost } from "#webview/window/client.ts";
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";
import { colorThemeSchema, textEditorSchema, workspaceFolderSchema } from "#webview/window/schema/workspace.ts";
import type { ColorTheme, Range, TextEditor } from "#webview/window/schema/workspace.ts";

import { subscribe } from "./events.ts";

/** VS Code's `TextDocumentShowOptions` as far as a page may use them, with the workspace folder's name. */
export interface ShowTextDocumentOptions {
  folder?: string;
  selection?: Range;
  preview?: boolean;
}

const optionalEditorSchema = z.optional(textEditorSchema);
const isOptionalEditor = createGuard(optionalEditorSchema);
const isNothing = createGuard(z.undefined());
const isTheme = createGuard(colorThemeSchema);
const isOptionalFolder = createGuard(z.optional(workspaceFolderSchema));

/** VS Code's `WorkspaceFolderPickOptions`. */
export interface WorkspaceFolderPickOptions {
  placeHolder?: string;
  ignoreFocusOut?: boolean;
}

export const editorWindow = {
  /** A snapshot of the active text editor, selected text included. */
  activeTextEditor() {
    return requestHost({
      call: {
        method: WINDOW_METHOD.ACTIVE_TEXT_EDITOR,
        args: {}
      },
      isAnswer: isOptionalEditor
    });
  },
  /** Opens a file, given relative to a workspace folder, in an editor. */
  async showTextDocument(path: string, options: ShowTextDocumentOptions = {}) {
    await requestHost({
      call: {
        method: WINDOW_METHOD.SHOW_TEXT_DOCUMENT,
        args: {
          ...options,
          path
        }
      },
      isAnswer: isNothing
    });
  },
  /** Lets the user pick a workspace folder; resolves with its name and place, or `undefined`. */
  showWorkspaceFolderPick(options: WorkspaceFolderPickOptions = {}) {
    return requestHost({
      call: {
        method: WINDOW_METHOD.SHOW_WORKSPACE_FOLDER_PICK,
        args: {
          options
        }
      },
      isAnswer: isOptionalFolder
    });
  },
  /** The kind of the active color theme. */
  activeColorTheme() {
    return requestHost({
      call: {
        method: WINDOW_METHOD.ACTIVE_COLOR_THEME,
        args: {}
      },
      isAnswer: isTheme
    });
  },
  onDidChangeActiveTextEditor(listener: (editor: TextEditor | undefined) => void) {
    return subscribe({
      subscription: {
        event: WINDOW_EVENT.CHANGE_ACTIVE_TEXT_EDITOR
      },
      schema: optionalEditorSchema,
      listener
    });
  },
  onDidChangeActiveColorTheme(listener: (theme: ColorTheme) => void) {
    return subscribe({
      subscription: {
        event: WINDOW_EVENT.CHANGE_ACTIVE_COLOR_THEME
      },
      schema: colorThemeSchema,
      listener
    });
  }
};
