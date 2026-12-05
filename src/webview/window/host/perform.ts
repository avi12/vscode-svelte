// Runs one allowed, validated call on VS Code's API
import * as vscode from "vscode";
import { commands, env, ThemeIcon, Uri, window } from "vscode";
import type { CancellationToken } from "vscode";

import type { WindowCall } from "#webview/window/protocol.ts";
import { WINDOW_METHOD } from "#webview/window/schema/names.ts";

import { isSchemeAllowed } from "./allowance.ts";
import type { WindowAllowance } from "./allowance.ts";
import { editorSnapshot, showTextDocument } from "./editor.ts";
import { readDirectory, readTextFile } from "./files.ts";
import { plainText, withoutUndefined } from "./values.ts";

type CallOf<Method extends WindowCall["method"]> = Extract<WindowCall, { method: Method }>;

/** What {@link perform} works on. */
export interface Performance {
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

async function openExternal({ target, allow }: { target: string; allow: WindowAllowance }) {
  const uri = Uri.parse(target, true);
  const { scheme } = uri;
  const isAllowed = isSchemeAllowed({
    allow,
    scheme
  });
  if (!isAllowed) {
    throw new Error(`The page may not open "${scheme}:" URIs`);
  }

  return env.openExternal(uri);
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
    case WINDOW_METHOD.GET_CONFIGURATION:
      return vscode.workspace.getConfiguration().get(call.args.setting);
    case WINDOW_METHOD.READ_FILE:
      return readTextFile(call.args);
    case WINDOW_METHOD.READ_DIRECTORY:
      return readDirectory(call.args);
    case WINDOW_METHOD.READ_CLIPBOARD:
      return env.clipboard.readText();
    case WINDOW_METHOD.WRITE_CLIPBOARD:
      return env.clipboard.writeText(call.args.value);
    case WINDOW_METHOD.OPEN_EXTERNAL:
      return openExternal({
        target: call.args.target,
        allow
      });
    case WINDOW_METHOD.EXECUTE_COMMAND:
      return commands.executeCommand(call.args.command, ...call.args.rest);
  }
}
