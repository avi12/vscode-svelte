// What the APIs use of VS Code, narrow enough to fake; `vscode-host.ts` answers it with the real module

/** What undoes itself. */
export interface Disposable {
  dispose(): unknown;
}

/** What the APIs use of the `ExtensionContext`. */
export interface HostContext {
  subscriptions: Disposable[];
  globalState: {
    keys(): readonly string[];
    get(key: string): unknown;
    update(key: string, value: unknown): PromiseLike<void>;
    setKeysForSync(keys: readonly string[]): void;
  };
  extension: {
    id: string;
    packageJSON: unknown;
  };
  extensionUri: { toString(): string };
  /** VS Code's `ExtensionMode`: 1 production, 2 development, 3 test. */
  extensionMode?: number;
  globalStorageUri: { toString(): string };
}

/** One editor tab. `key` is VS Code's own object, by which the tab keeps its id. */
export interface HostTab {
  key: object;
  label: string;
  url: string | undefined;
  isActive: boolean;
  isPinned: boolean;
  isGroupActive: boolean;
  groupId: number;
  index: number;
}

/** The tabs one change of VS Code's concerns. */
export interface TabChanges {
  opened: HostTab[];
  closed: HostTab[];
  changed: HostTab[];
}

/** What VS Code tells of its window. */
export interface HostWindowState {
  focused: boolean;
  /** Whether the user interacted with the window lately. */
  active: boolean;
}

/** A status bar item. */
export interface StatusItem extends Disposable {
  text: string;
  tooltip: string;
  command: string | undefined;
  show(): void;
}

/** Where a status bar item goes. */
interface StatusItemRequest {
  id: string;
  isRight: boolean;
  priority: number | undefined;
}

/** An enabled extension. */
export interface HostExtension {
  id: string;
  packageJSON: unknown;
  /** Where its folder is. */
  uri: string;
}

/** What is known of a file. */
interface HostStat {
  isDirectory: boolean;
  mtime: number;
}

/** Files by their URI, through `workspace.fs`, so remote ones work too. */
export interface HostFiles {
  read(url: string): PromiseLike<Uint8Array>;
  write(request: { url: string; data: Uint8Array }): PromiseLike<void>;
  stat(url: string): PromiseLike<HostStat | undefined>;
  list(url: string): PromiseLike<
    {
      name: string;
      isDirectory: boolean;
    }[]
  >;
  makeDirectory(url: string): PromiseLike<void>;
  remove(request: { url: string; isRecursive: boolean }): PromiseLike<void>;
  join(request: { url: string; name: string }): string;
}

/** What a file dialog is asked. */
interface PickRequest {
  /** Extensions without dots, by the dialog's label for them. */
  filters: Record<string, string[]> | undefined;
}

/** The calls into VS Code. */
export interface EditorHost {
  files: HostFiles;
  pickOpen(
    request: PickRequest & {
      isFolder: boolean;
      isMany: boolean;
    }
  ): PromiseLike<string[] | undefined>;
  pickSave(request: PickRequest & { suggestedName: string | undefined }): PromiseLike<string | undefined>;
  readClipboard(): PromiseLike<string>;
  writeClipboard(text: string): PromiseLike<void>;
  language(): string;
  openExternal(url: string): PromiseLike<boolean>;
  showMessage(request: { message: string; buttons: string[] }): PromiseLike<string | undefined>;
  confirm(request: { message: string; action: string }): PromiseLike<boolean>;
  /** The path the user chose, which VS Code's dialog already confirmed overwriting. */
  pickSavePath(defaultPath: string): PromiseLike<string | undefined>;
  /** The first workspace folder on disk. */
  workspacePath(): string | undefined;
  revealInOs(path: string): PromiseLike<unknown>;
  openFolder(path: string): PromiseLike<unknown>;
  executeCommand(request: { command: string; args: unknown[] }): PromiseLike<unknown>;
  registerCommand(request: { command: string; callback: () => void }): Disposable;
  createStatusItem(request: StatusItemRequest): StatusItem;
  tabs(): HostTab[];
  onDidChangeTabs(listener: (changes: TabChanges) => void): Disposable;
  openResource(url: string): PromiseLike<unknown>;
  closeTabs(keys: object[]): PromiseLike<unknown>;
  windowState(): HostWindowState;
  onDidChangeWindowState(listener: (state: HostWindowState) => void): Disposable;
  getSession(request: { provider: string; scopes: string[]; isInteractive: boolean }): PromiseLike<
    | {
        accessToken: string;
        scopes: readonly string[];
      }
    | undefined
  >;
  extensions(): HostExtension[];
  /** The list of extensions changed: one was installed, uninstalled, enabled or disabled. */
  onDidChangeExtensions(listener: () => void): Disposable;
  joinExtensionUri(path: string): string;
  /** The URL by which VS Code's window reaches `url` of the extension host, forwarded in a remote window. */
  externalUrl(url: string): PromiseLike<string>;
  /** The document of the page in the folder `page`, with the built pages and public files below `base`. */
  pageShell(page: { page: string; base: string }): string;
}
