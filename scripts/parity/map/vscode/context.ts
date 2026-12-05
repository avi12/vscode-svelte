// The objects the editor hands an extension
import { asIs, asIsEach, chrome, web } from "./kinds.ts";
import type { Namespaces } from "./kinds.ts";

const EXTENSION_FILES = "A web page's URLs are not an installed extension's files";
const FILES = "web.navigator.storage.getDirectory web.showDirectoryPicker";

export const CONTEXT: Namespaces = {
  ExtensionContext: {
    globalState: web({
      api: "localStorage",
      has: "web.localStorage web.chrome.storage.local"
    }),
    globalStorageUri: web({
      api: "StorageManager.getDirectory",
      has: "web.navigator.storage.getDirectory"
    }),
    extensionUri: chrome({
      api: "runtime.getURL",
      why: EXTENSION_FILES,
      has: "web.chrome.runtime.getURL"
    }),
    asAbsolutePath: chrome({
      api: "runtime.getURL",
      why: EXTENSION_FILES,
      has: "web.chrome.runtime.getURL"
    }),
    extensionMode: chrome({
      api: "management.getSelf",
      why: "No web API says how code was installed",
      has: "web.chrome.management.getSelf"
    }),
    extension: chrome({
      api: "runtime.getManifest",
      why: "A web app manifest is not readable as an object",
      has: "web.chrome.runtime.getManifest web.chrome.runtime.id"
    }),
    workspaceState: asIs({ why: "sessionStorage and chrome.storage are not kept per workspace" }),
    secrets: asIs({ why: "Credential Management stores sign-ins, not arbitrary secrets" }),
    subscriptions: asIs({ why: "An AbortSignal ends listeners but does not take disposables" }),
    ...asIsEach({
      names: `extensionPath environmentVariableCollection storageUri storagePath globalStoragePath logUri logPath
        languageModelAccessInformation`
    })
  },
  Memento: {
    keys: web({
      api: "Storage.key",
      has: "web.localStorage.key web.localStorage.length"
    }),
    get: web({
      api: "Storage.getItem",
      has: "web.localStorage.getItem"
    }),
    update: web({
      api: "Storage.setItem",
      has: "web.localStorage.setItem web.localStorage.removeItem"
    })
  },
  SecretStorage: asIsEach({
    names: "keys get store delete onDidChange",
    why: "No standard or chrome.* API stores arbitrary secrets encrypted"
  }),
  Clipboard: {
    readText: web({
      api: "Clipboard.readText",
      has: "web.navigator.clipboard.readText window.env.clipboard.readText"
    }),
    writeText: web({
      api: "Clipboard.writeText",
      has: "web.navigator.clipboard.writeText window.env.clipboard.writeText"
    })
  },
  FileSystem: {
    stat: web({
      api: "FileSystemFileHandle.getFile",
      has: FILES
    }),
    readDirectory: web({
      api: "FileSystemDirectoryHandle",
      has: `${FILES} window.workspace.fs.readDirectory`
    }),
    createDirectory: web({
      api: "FileSystemDirectoryHandle.getDirectoryHandle",
      has: FILES
    }),
    readFile: web({
      api: "FileSystemFileHandle.getFile",
      has: `${FILES} window.workspace.fs.readFile`
    }),
    writeFile: web({
      api: "FileSystemFileHandle.createWritable",
      has: FILES
    }),
    delete: web({
      api: "FileSystemDirectoryHandle.removeEntry",
      has: FILES
    }),
    ...asIsEach({
      names: "rename copy isWritableFileSystem",
      why: "The standard has no move, copy or writability query yet"
    })
  },
  Webview: {
    postMessage: web({ api: "MessagePort.postMessage" }),
    onDidReceiveMessage: web({ api: "MessagePort.onmessage" }),
    asWebviewUri: chrome({
      api: "runtime.getURL",
      why: EXTENSION_FILES
    }),
    ...asIsEach({ names: "options html cspSource" })
  }
};
