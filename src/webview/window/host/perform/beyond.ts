// Runs one allowed, validated call of the `workspace`, `env` or `commands` namespace on VS Code's API
import * as vscode from "vscode";
import { commands, env, Uri } from "vscode";

import { isSchemeAllowed } from "#webview/window/host/allowance.ts";
import type { WindowAllowance } from "#webview/window/host/allowance.ts";
import { copyTarget, createDirectory, deleteTarget, renameTarget } from "#webview/window/host/files/changes.ts";
import { readDirectory, readTextFile, statTarget, writeTextFile } from "#webview/window/host/files/files.ts";
import type { WindowCall } from "#webview/window/protocol.ts";
import { WINDOW_METHOD } from "#webview/window/schema/names.ts";

import { relayFetch } from "./relay-fetch.ts";

/** The calls outside the `window` namespace. */
type BeyondWindowCall = Exclude<WindowCall, { method: `window.${string}` }>;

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
export async function performBeyondWindow({ call, allow }: { call: BeyondWindowCall; allow: WindowAllowance }) {
  switch (call.method) {
    case WINDOW_METHOD.UPDATE_CONFIGURATION: {
      const { setting, value, target } = call.args;
      return vscode.workspace.getConfiguration().update(setting, value, target);
    }

    case WINDOW_METHOD.STAT:
      return statTarget(call.args);
    case WINDOW_METHOD.WRITE_FILE:
      return writeTextFile(call.args);
    case WINDOW_METHOD.CREATE_DIRECTORY:
      return createDirectory(call.args);
    case WINDOW_METHOD.DELETE:
      return deleteTarget(call.args);
    case WINDOW_METHOD.RENAME:
      return renameTarget(call.args);
    case WINDOW_METHOD.COPY:
      return copyTarget(call.args);
    case WINDOW_METHOD.FETCH:
      return relayFetch({
        request: call.args,
        allow
      });
    case WINDOW_METHOD.LANGUAGE:
      return env.language;
    case WINDOW_METHOD.APP_NAME:
      return env.appName;
    case WINDOW_METHOD.UI_KIND:
      return env.uiKind;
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
