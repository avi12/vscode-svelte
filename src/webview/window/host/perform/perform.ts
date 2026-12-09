// Runs one allowed, validated call on VS Code's API
import { ThemeIcon, Uri, window } from "vscode";
import type { CancellationToken } from "vscode";

import type { WindowAllowance } from "#webview/window/host/allowance.ts";
import { editorSnapshot, showTextDocument } from "#webview/window/host/editor.ts";
import { plainText, withoutUndefined } from "#webview/window/host/values.ts";
import type { WindowCall } from "#webview/window/protocol.ts";
import { WINDOW_METHOD } from "#webview/window/schema/names.ts";

import { performBeyondWindow } from "./beyond.ts";

type CallOf<Method extends WindowCall["method"]> = Extract<WindowCall, { method: Method }>;

/** What {@link perform} works on. */
interface Performance {
  /** A call that finishes by itself; progress is driven by the page instead. */
  call: Exclude<WindowCall, { method: typeof WINDOW_METHOD.WITH_PROGRESS }>;
  allow: WindowAllowance;
  /** Cancelled when the page or the host that asked is gone, which closes a quick pick or an input box. */
  token: CancellationToken;
}

type MessageCall = CallOf<
  | typeof WINDOW_METHOD.SHOW_INFORMATION_MESSAGE
  | typeof WINDOW_METHOD.SHOW_WARNING_MESSAGE
  | typeof WINDOW_METHOD.SHOW_ERROR_MESSAGE
>;

/** Each item with its place, which the page maps back to its own item. */
function numbered<Item extends object>(items: readonly Item[]) {
  return items.map((item, index) => ({
    ...withoutUndefined(item),
    index
  }));
}

async function showMessage({ method, args: { message, options, items } }: MessageCall) {
  const show = {
    [WINDOW_METHOD.SHOW_INFORMATION_MESSAGE]: window.showInformationMessage,
    [WINDOW_METHOD.SHOW_WARNING_MESSAGE]: window.showWarningMessage,
    [WINDOW_METHOD.SHOW_ERROR_MESSAGE]: window.showErrorMessage
  }[method];
  const chosen = await show(plainText(message), withoutUndefined(options), ...numbered(items));
  return chosen?.index;
}

async function showQuickPick({
  items,
  options,
  token
}: CallOf<typeof WINDOW_METHOD.SHOW_QUICK_PICK>["args"] & { token: CancellationToken }) {
  const offered = items.map(({ iconId, ...item }) => ({
    ...item,
    ...(iconId === undefined ? {} : { iconPath: new ThemeIcon(iconId) })
  }));
  const chosen = await window.showQuickPick(numbered(offered), withoutUndefined(options), token);
  if (chosen === undefined) {
    return undefined;
  }

  // With `canPickMany`, VS Code answers an array
  return Array.isArray(chosen) ? chosen.map(({ index }) => index) : chosen.index;
}

/** A dialog's options with its `defaultUri` parsed. */
function dialogOptions<Options extends { defaultUri?: string | undefined }>({ defaultUri, ...options }: Options) {
  return {
    ...withoutUndefined(options),
    ...(defaultUri === undefined ? {} : { defaultUri: Uri.parse(defaultUri, true) })
  };
}

async function showWorkspaceFolderPick(options: CallOf<typeof WINDOW_METHOD.SHOW_WORKSPACE_FOLDER_PICK>["args"]) {
  const folder = await window.showWorkspaceFolderPick(withoutUndefined(options.options));
  return (
    folder && {
      name: folder.name,
      index: folder.index
    }
  );
}

/** Performs `call` and answers what crosses back to the page. */
export async function perform({ call, allow, token }: Performance) {
  switch (call.method) {
    case WINDOW_METHOD.SHOW_QUICK_PICK:
      return showQuickPick({
        ...call.args,
        token
      });
    case WINDOW_METHOD.SHOW_INPUT_BOX:
      return window.showInputBox(withoutUndefined(call.args.options), token);
    case WINDOW_METHOD.SHOW_INFORMATION_MESSAGE:
    case WINDOW_METHOD.SHOW_WARNING_MESSAGE:
    case WINDOW_METHOD.SHOW_ERROR_MESSAGE:
      return showMessage(call);
    case WINDOW_METHOD.SHOW_OPEN_DIALOG: {
      const uris = await window.showOpenDialog(dialogOptions(call.args.options));
      return uris?.map(uri => uri.toString());
    }

    case WINDOW_METHOD.SHOW_SAVE_DIALOG: {
      const uri = await window.showSaveDialog(dialogOptions(call.args.options));
      return uri?.toString();
    }

    case WINDOW_METHOD.ACTIVE_TEXT_EDITOR:
      return editorSnapshot(window.activeTextEditor);
    case WINDOW_METHOD.SHOW_TEXT_DOCUMENT:
      return showTextDocument(call.args);
    case WINDOW_METHOD.SHOW_WORKSPACE_FOLDER_PICK:
      return showWorkspaceFolderPick(call.args);
    case WINDOW_METHOD.ACTIVE_COLOR_THEME:
      return { kind: window.activeColorTheme.kind };
    default:
      return performBeyondWindow({
        call,
        allow
      });
  }
}
