import { asIs, asIsEach, chrome, web } from "./kinds.ts";
import type { Namespaces } from "./kinds.ts";

export const WORKSPACE: Namespaces = {
  workspace: {
    fs: web({
      api: "StorageManager.getDirectory",
      why: "The standard reaches handles the user grants and private storage, not any URI",
      has: "web.navigator.storage.getDirectory web.showDirectoryPicker window.workspace.fs"
    }),
    encode: web({
      api: "TextEncoder.encode",
      native: true
    }),
    decode: web({
      api: "TextDecoder.decode",
      native: true
    }),
    registerFileSystemProvider: chrome({
      api: "fileSystemProvider.mount",
      why: "No web API lets a page serve a file system"
    }),
    getConfiguration: asIs({
      why: "Contributed, scoped settings; chrome.storage holds only the extension's own values",
      has: "window.workspace.getConfiguration"
    }),
    onDidChangeConfiguration: asIs({
      why: "The storage event and chrome.storage.onChanged report stored values, not settings",
      has: "window.workspace.onDidChangeConfiguration"
    }),
    createFileSystemWatcher: asIs({
      why: "FileSystemObserver is not yet a standard",
      has: "window.workspace.createFileSystemWatcher"
    }),
    ...asIsEach({
      names: `rootPath workspaceFolders name workspaceFile textDocuments notebookDocuments isTrusted
        onDidChangeWorkspaceFolders onDidOpenTextDocument onDidCloseTextDocument onDidChangeTextDocument
        onWillSaveTextDocument onDidSaveTextDocument onDidChangeNotebookDocument onWillSaveNotebookDocument
        onDidSaveNotebookDocument onDidOpenNotebookDocument onDidCloseNotebookDocument onWillCreateFiles
        onDidCreateFiles onWillDeleteFiles onDidDeleteFiles onWillRenameFiles onDidRenameFiles
        onDidGrantWorkspaceTrust getWorkspaceFolder asRelativePath updateWorkspaceFolders findFiles save saveAs
        saveAll applyEdit openTextDocument registerTextDocumentContentProvider openNotebookDocument
        registerNotebookSerializer registerTaskProvider`
    })
  }
};
