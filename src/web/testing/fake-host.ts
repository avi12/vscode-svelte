import type { EditorHost, HostContext, HostExtension, HostWindowState, TabChanges } from "#web/core/host.ts";
// A VS Code in memory: what the web APIs are tested over
import { createWebOn } from "#web/create.ts";
import type { WebOptions } from "#web/create.ts";

/** What a test makes the fake editor answer. */
interface FakeAnswers {
  confirm: boolean;
  savePath: string | undefined;
  open: string[] | undefined;
  save: string | undefined;
  workspace: string | undefined;
  state: HostWindowState;
}

/** What the fake saw, and the answers a test sets. */
export function createFake() {
  const files = new Map<string, Uint8Array | null>();
  const commands = new Map<string, () => void>();
  const tabListeners = new Set<(changes: TabChanges) => void>();
  const stateListeners = new Set<(state: HostWindowState) => void>();
  const messages: {
    message: string;
    buttons: string[];
    answer: (choice?: string) => void;
  }[] = [];
  const answers: FakeAnswers = {
    confirm: false,
    savePath: undefined,
    open: undefined,
    save: undefined,
    workspace: undefined,
    state: {
      focused: true,
      active: true
    }
  };
  const extensionList: HostExtension[] = [];
  const extensionListeners = new Set<() => void>();
  const memento = new Map<string, unknown>();
  const synced: string[][] = [];
  const asked: string[] = [];

  function disposableOf(remove: () => void) {
    return { dispose: remove };
  }

  const host: EditorHost = {
    files: {
      async read(url) {
        return files.get(url) ?? new Uint8Array();
      },
      async write({ url, data }) {
        files.set(url, new Uint8Array(data));
      },
      async stat(url) {
        const entry = files.get(url);
        return entry === undefined
          ? undefined
          : {
              isDirectory: entry === null,
              mtime: 0
            };
      },
      async list(url) {
        return [...files]
          .filter(([key]) => key.startsWith(`${url}/`) && !key.slice(url.length + 1).includes("/"))
          .map(([key, entry]) => ({
            name: key.slice(url.length + 1),
            isDirectory: entry === null
          }));
      },
      async makeDirectory(url) {
        files.set(url, null);
      },
      async remove({ url }) {
        files.delete(url);
      },
      join: ({ url, name }) => `${url}/${name}`
    },
    pickOpen: async () => answers.open,
    pickSave: async () => answers.save,
    readClipboard: async () => "clip",
    async writeClipboard(text) {
      asked.push(`clipboard:${text}`);
    },
    language: () => "he",
    openExternal: async url => asked.push(`external:${url}`) > 0,
    showMessage({ message, buttons }) {
      const { promise, resolve } = Promise.withResolvers<string | undefined>();
      messages.push({
        message,
        buttons,
        answer: resolve
      });
      return promise;
    },
    async confirm({ message }) {
      asked.push(`confirm:${message}`);
      return answers.confirm;
    },
    pickSavePath: async () => answers.savePath,
    workspacePath: () => answers.workspace,
    revealInOs: async path => asked.push(`reveal:${path}`),
    openFolder: async path => asked.push(`folder:${path}`),
    executeCommand: async ({ command }) => asked.push(`command:${command}`),
    registerCommand({ command, callback }) {
      if (commands.has(command)) {
        throw new Error(`command '${command}' already exists`);
      }

      commands.set(command, callback);
      return disposableOf(() => commands.delete(command));
    },
    createStatusItem: () => ({
      text: "",
      tooltip: "",
      command: undefined,
      show: () => undefined,
      dispose: () => undefined
    }),
    tabs: () => [],
    onDidChangeTabs(listener) {
      tabListeners.add(listener);
      return disposableOf(() => tabListeners.delete(listener));
    },
    openResource: async url => asked.push(`resource:${url}`),
    closeTabs: async () => undefined,
    windowState: () => answers.state,
    onDidChangeWindowState(listener) {
      stateListeners.add(listener);
      return disposableOf(() => stateListeners.delete(listener));
    },
    getSession: async () => undefined,
    extensions: () => [...extensionList],
    onDidChangeExtensions(listener) {
      extensionListeners.add(listener);
      return disposableOf(() => extensionListeners.delete(listener));
    },
    joinExtensionUri: path => `file:///extension/${path}`,
    externalUrl: async url => url,
    pageShell: ({ page, base }) => `<script src="${base}/${page}.js"></script>`
  };

  /** One generation of an extension: `end` is what a hot swap does to it before the next. */
  function generation({ id, options, version = "1.0.0" }: { id: string; options?: WebOptions; version?: string }) {
    const context: HostContext = {
      subscriptions: [],
      globalState: {
        keys: () => [...memento.keys()],
        get: key => memento.get(key),
        async update(key, value) {
          if (value === undefined) {
            memento.delete(key);
          } else {
            memento.set(key, value);
          }
        },
        setKeysForSync(keys) {
          synced.push([...keys]);
        }
      },
      extension: {
        id,
        packageJSON: {
          version,
          contributes: {
            commands: [
              {
                command: "a.run",
                title: "Run"
              }
            ],
            keybindings: [
              {
                command: "a.run",
                key: "ctrl+r"
              }
            ]
          }
        }
      },
      extensionUri: {
        toString: () => "file:///extension"
      },
      globalStorageUri: {
        toString: () => "file:///storage"
      }
    };
    return {
      web: createWebOn({
        host,
        context,
        options
      }),
      end() {
        for (const subscription of context.subscriptions.splice(0)) {
          subscription.dispose();
        }
      }
    };
  }

  return {
    host,
    generation,
    files,
    extensionList,
    changeExtensions() {
      for (const listener of extensionListeners) {
        listener();
      }
    },
    commands,
    messages,
    answers,
    memento,
    synced,
    asked,
    tabListeners,
    stateListeners
  };
}
