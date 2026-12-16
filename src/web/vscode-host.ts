// `EditorHost` over the real `vscode` module
import { posix } from "node:path";

import {
  authentication,
  commands,
  env,
  extensions,
  FileSystemError,
  FileType,
  StatusBarAlignment,
  TabInputCustom,
  TabInputNotebook,
  TabInputText,
  Uri,
  window,
  workspace
} from "vscode";
import type { ExtensionContext, Tab } from "vscode";

import { PAGES_OUT_FOLDER } from "#shared/protocol.ts";
import { pageHtml } from "#webview/webview.ts";

import type { EditorHost, HostFiles, HostTab } from "./core/host.ts";

const FILE_SCHEME = "file";
/** `FileSystemError.code` of a missing file. */
const FILE_NOT_FOUND = "FileNotFound";

function parse(url: string) {
  return Uri.parse(url, true);
}

const files = {
  read: url => workspace.fs.readFile(parse(url)),
  write: ({ url, data }) => workspace.fs.writeFile(parse(url), data),
  async stat(url) {
    try {
      const { type, mtime } = await workspace.fs.stat(parse(url));
      return {
        isDirectory: (type & FileType.Directory) !== 0,
        mtime
      };
    } catch (error) {
      if (error instanceof FileSystemError && error.code === FILE_NOT_FOUND) {
        return undefined;
      }

      throw error;
    }
  },
  async list(url) {
    const entries = await workspace.fs.readDirectory(parse(url));
    return entries.map(([name, type]) => ({
      name,
      isDirectory: (type & FileType.Directory) !== 0
    }));
  },
  makeDirectory: url => workspace.fs.createDirectory(parse(url)),
  remove: ({ url, isRecursive }) => workspace.fs.delete(parse(url), { recursive: isRecursive }),
  join: ({ url, name }) => Uri.joinPath(parse(url), name).toString()
} satisfies HostFiles;

function urlOf({ input }: Tab) {
  const hasUri = input instanceof TabInputText || input instanceof TabInputCustom || input instanceof TabInputNotebook;
  return hasUri ? input.uri.toString() : undefined;
}

function describeTab(tab: Tab) {
  return {
    key: tab,
    label: tab.label,
    url: urlOf(tab),
    isActive: tab.isActive,
    isPinned: tab.isPinned,
    isGroupActive: tab.group.isActive,
    groupId: tab.group.viewColumn,
    index: tab.group.tabs.indexOf(tab)
  } satisfies HostTab;
}

function allTabs() {
  return window.tabGroups.all.flatMap(group => group.tabs);
}

function createStatusItem({ id, isRight, priority }: Parameters<EditorHost["createStatusItem"]>[0]) {
  const item = window.createStatusBarItem(id, isRight ? StatusBarAlignment.Right : StatusBarAlignment.Left, priority);
  return {
    set text(text: string) {
      item.text = text;
    },
    set tooltip(tooltip: string) {
      item.tooltip = tooltip;
    },
    set command(command: string | undefined) {
      item.command = command;
    },
    show: () => item.show(),
    dispose: () => item.dispose()
  };
}

/** The `EditorHost` of this extension. */
export function vscodeHost(extensionUri: ExtensionContext["extensionUri"]) {
  return {
    files,
    async pickOpen({ filters, isFolder, isMany }) {
      const chosen = await window.showOpenDialog({
        canSelectFiles: !isFolder,
        canSelectFolders: isFolder,
        canSelectMany: isMany,
        ...(filters && {
          filters
        })
      });
      return chosen?.map(uri => uri.toString());
    },
    async pickSave({ filters, suggestedName }) {
      const folder = workspace.workspaceFolders?.[0]?.uri;
      const chosen = await window.showSaveDialog({
        ...(folder &&
          suggestedName && {
            defaultUri: Uri.joinPath(folder, suggestedName)
          }),
        ...(filters && {
          filters
        })
      });
      return chosen?.toString();
    },
    readClipboard: () => env.clipboard.readText(),
    writeClipboard: text => env.clipboard.writeText(text),
    language: () => env.language,
    openExternal: url => env.openExternal(parse(url)),
    showMessage: ({ message, buttons }) => window.showInformationMessage(message, ...buttons),
    async confirm({ message, action }) {
      return (await window.showWarningMessage(message, { modal: true }, action)) === action;
    },
    async pickSavePath(defaultPath) {
      return (await window.showSaveDialog({ defaultUri: Uri.file(defaultPath) }))?.fsPath;
    },
    workspacePath: () => workspace.workspaceFolders?.find(({ uri }) => uri.scheme === FILE_SCHEME)?.uri.fsPath,
    revealInOs: path => commands.executeCommand("revealFileInOS", Uri.file(path)),
    openFolder: path => env.openExternal(Uri.file(path)),
    executeCommand: ({ command, args }) => commands.executeCommand(command, ...args),
    registerCommand: ({ command, callback }) => commands.registerCommand(command, callback),
    createStatusItem,
    tabs: () => allTabs().map(describeTab),
    onDidChangeTabs: listener =>
      window.tabGroups.onDidChangeTabs(({ opened, closed, changed }) =>
        listener({
          opened: opened.map(describeTab),
          // A closed tab is in no group's list any more
          closed: closed.map(describeTab),
          changed: changed.map(describeTab)
        })
      ),
    openResource: url => commands.executeCommand("vscode.open", parse(url)),
    closeTabs: keys => window.tabGroups.close(allTabs().filter(tab => keys.includes(tab))),
    windowState: () => window.state,
    onDidChangeWindowState: listener => window.onDidChangeWindowState(listener),
    getSession: ({ provider, scopes, isInteractive }) =>
      authentication.getSession(provider, scopes, isInteractive ? { createIfNone: true } : { silent: true }),
    extensions: () =>
      extensions.all.map(({ id, packageJSON, extensionUri: uri }) => ({
        id,
        packageJSON,
        uri: uri.toString()
      })),
    onDidChangeExtensions: listener => extensions.onDidChange(listener),
    joinExtensionUri: path => Uri.joinPath(extensionUri, path).toString(),
    externalUrl: async url => (await env.asExternalUri(parse(url))).toString(true),
    // The webview's own shell, for a browser: the same pages, built or served by `dev`, under the page's own origin
    pageShell({ page, base }) {
      const pages = Uri.joinPath(extensionUri, PAGES_OUT_FOLDER).path;
      const webview = {
        cspSource: "'self'",
        asWebviewUri: (uri: Uri) => Uri.parse([base, posix.relative(pages, uri.path)].filter(Boolean).join("/"))
      };
      return pageHtml({
        webview,
        extensionUri,
        page
      });
    }
  } satisfies EditorHost;
}
