// What VS Code has for each `chrome.*` namespace. What `vscode-svelte/web` implements of it is read from the exports
import { Counterpart } from "./areas.ts";

interface ChromeRow {
  counterpart: typeof Counterpart.VSCODE | typeof Counterpart.NONE;
  members?: string;
}

function code(members: string) {
  return {
    counterpart: Counterpart.VSCODE,
    members
  } satisfies ChromeRow;
}

const NONE = `accessibilityFeatures audio bookmarks browserAction browsingData certificateProvider contentSettings cookies
  declarativeContent declarativeNetRequest declarativeWebRequest desktopCapture devtools.inspectedWindow
  devtools.network devtools.panels devtools.performance devtools.recorder documentScan dom enterprise.deviceAttributes
  enterprise.hardwarePlatform enterprise.login enterprise.networkingAttributes enterprise.platformKeys events
  extensionTypes fileBrowserHandler fontSettings gcm history input.ime instanceID loginState mimeHandler offscreen
  pageAction pageCapture platformKeys power printerProvider printing printingMetrics privacy proxy publicSuffix
  readingList search sessions system.cpu system.display system.memory system.storage systemLog tabCapture topSites
  ttsEngine types tts userScripts vpnProvider wallpaper webAuthenticationProxy webNavigation webRequest`;

export const CHROME_AREAS: Record<string, ChromeRow> = {
  ...Object.fromEntries(
    NONE.split(/\s+/).map(name => [
      name,
      {
        counterpart: Counterpart.NONE
      }
    ])
  ),
  action: code("window.createStatusBarItem"),
  alarms: {
    counterpart: Counterpart.NONE
  },
  commands: code("commands.registerCommand commands.getCommands"),
  contextMenus: code("commands.registerCommand"),
  debugger: code("debug.startDebugging"),
  downloads: code("window.showSaveDialog workspace.fs"),
  extension: code("ExtensionContext.extension"),
  fileSystemProvider: code("workspace.registerFileSystemProvider"),
  i18n: code("l10n.t env.language"),
  identity: code("authentication.getSession authentication.getAccounts"),
  idle: code("window.state window.onDidChangeWindowState"),
  management: code("extensions.all extensions.getExtension"),
  notifications: code("window.showInformationMessage"),
  omnibox: code("window.showQuickPick"),
  permissions: code("ExtensionContext.languageModelAccessInformation"),
  runtime: code("ExtensionContext.extension ExtensionContext.extensionUri"),
  scripting: code("workspace.applyEdit"),
  sidePanel: code("window.registerWebviewViewProvider"),
  storage: code("ExtensionContext.globalState ExtensionContext.workspaceState Memento.update"),
  tabGroups: code("window.tabGroups"),
  tabs: code("window.tabGroups window.showTextDocument window.createWebviewPanel"),
  windows: code("window.state window.onDidChangeWindowState")
};
