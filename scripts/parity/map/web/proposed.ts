// Proposed APIs comparable to a web or `chrome.*` API. Judged from the proposal names that VS Code 1.148.0 ships; their
// declarations are not on disk, so no member of them is verified, and an extension cannot publish with them
export const PROPOSED_VERSION = "1.148.0";

export const PROPOSED = [
  {
    name: "browser",
    near: "chrome.tabs, chrome.debugger (the integrated browser's tabs)"
  },
  {
    name: "environmentPower",
    near: "chrome.power, chrome.idle, WakeLock"
  },
  {
    name: "envIsConnectionMetered",
    near: "Network Information (not in the libraries)"
  },
  {
    name: "externalUriOpener",
    near: "Navigator.registerProtocolHandler"
  },
  {
    name: "fsChunks",
    near: "FileSystemFileHandle positional reads and writes"
  },
  {
    name: "ipc",
    near: "MessageChannel"
  },
  {
    name: "dataChannels",
    near: "BroadcastChannel"
  },
  {
    name: "speech",
    near: "SpeechSynthesis, speech recognition"
  },
  {
    name: "authSession",
    near: "chrome.identity"
  },
  {
    name: "notebookMessaging",
    near: "MessagePort"
  }
] as const;
