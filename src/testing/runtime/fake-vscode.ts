// VS Code's side of the live API, as the runtime's tests need it.
import assert from "node:assert/strict";

import type * as vscode from "vscode";

import { isEditableEditor, isReadonlyEditor, isTextDocument, isTextEditor } from "#testing/runtime/fake-guards.ts";
import {
  fakeDecorationType,
  fakeDiagnosticCollection,
  fakeLanguageStatus,
  fakeQuickInput,
  fakeTerminal
} from "#testing/runtime/live/fakes/fake-resources.ts";

export const FAILING_ITEM = "failing";
export const DISPOSE_FAILURE = new Error("dispose failed");

interface EditorSearch<Provider> {
  viewType: string;
  isKind(value: unknown): value is Provider;
}

/** VS Code's disposable class. */
class Disposable {
  #callOnDispose: () => unknown;
  constructor(callOnDispose: () => unknown) {
    this.#callOnDispose = callOnDispose;
  }
  dispose() {
    this.#callOnDispose();
  }
}

/** VS Code's event emitter, which also tells how many listen. */
class EventEmitter<T> {
  #listeners = new Set<(value: T) => unknown>();
  readonly event = (listener: (value: T) => unknown) => {
    this.#listeners.add(listener);
    return new Disposable(() => this.#listeners.delete(listener));
  };
  get listenerCount() {
    return this.#listeners.size;
  }
  dispose() {
    this.#listeners.clear();
  }
  fire(value: T) {
    for (const listener of Array.from(this.#listeners)) {
      listener(value);
    }
  }
}

/** A URI with its state in a #private field. */
class FakeUri {
  #path: string;
  constructor(path: string) {
    this.#path = path;
  }
  static file(path: string) {
    return new FakeUri(path);
  }
  get fsPath() {
    return this.#path;
  }
}

/** State in #private fields like VS Code's, so any call with a proxy as `this` throws. */
class FakeWebview implements vscode.Webview {
  readonly cspSource = "fake-csp-source";
  #html = "";
  #htmlLoads = 0;
  #options: vscode.WebviewOptions = {};
  #received = new EventEmitter<unknown>();
  #posted: unknown[] = [];
  get html() {
    return this.#html;
  }
  /** Like VS Code: setting the html the page already shows does not reload it. */
  set html(value: string) {
    if (value === this.#html) {
      return;
    }

    this.#html = value;
    this.#htmlLoads++;
  }
  get htmlLoads() {
    return this.#htmlLoads;
  }
  get options() {
    return this.#options;
  }
  set options(value) {
    this.#options = value;
  }
  get onDidReceiveMessage() {
    return this.#received.event;
  }
  get messageListeners() {
    return this.#received.listenerCount;
  }
  get posted() {
    return this.#posted;
  }
  postMessage(message: unknown) {
    this.#posted.push(message);
    return Promise.resolve(true);
  }
  receive(message: unknown) {
    this.#received.fire(message);
  }
  asWebviewUri(localResource: vscode.Uri) {
    return localResource;
  }
}

class FakeWebviewView implements vscode.WebviewView {
  readonly viewType: string;
  #webview = new FakeWebview();
  #title = "";
  #disposed = new EventEmitter<void>();
  #visibilityChanged = new EventEmitter<void>();
  #isVisible = false;
  constructor(viewType: string) {
    this.viewType = viewType;
  }
  get webview() {
    return this.#webview;
  }
  get title() {
    return this.#title;
  }
  set title(value) {
    this.#title = value;
  }
  get onDidDispose() {
    return this.#disposed.event;
  }
  get visible() {
    return this.#isVisible;
  }
  get onDidChangeVisibility() {
    return this.#visibilityChanged.event;
  }
  show() {
    this.#isVisible = true;
    this.#visibilityChanged.fire();
  }
  hide() {
    this.#isVisible = false;
    this.#visibilityChanged.fire();
  }
  close() {
    this.#disposed.fire();
  }
}

/** A custom editor's panel. */
class FakeWebviewPanel {
  #webview = new FakeWebview();
  #disposed = new EventEmitter<void>();
  #viewStateChanged = new EventEmitter<void>();
  get webview() {
    return this.#webview;
  }
  get onDidDispose() {
    return this.#disposed.event;
  }
  get onDidChangeViewState() {
    return this.#viewStateChanged.event;
  }
  get viewStateListeners() {
    return this.#viewStateChanged.listenerCount;
  }
  /** The panel as VS Code hands it to a custom editor provider, with the members the tests reach. */
  asPanel() {
    assert.ok(isPanel(this));
    return this;
  }
  dispose() {
    this.#disposed.fire();
  }
}

/** An emitter of its own, for an event a test fires. */
export function createEventEmitter<Value>() {
  return new EventEmitter<Value>();
}

/** A panel VS Code opens a custom editor in. */
export function createPanel() {
  return new FakeWebviewPanel();
}

/** Whether `value` is what `isPanel` names. */
function isPanel(value: unknown): value is vscode.WebviewPanel {
  return value instanceof FakeWebviewPanel;
}

/** Whether `value` is what `isUri` names. */
function isUri(value: unknown): value is vscode.Uri {
  return value instanceof FakeUri;
}

/** A file's URI, as VS Code hands it to a provider. */
export function fakeUri(path: string) {
  const uri: unknown = FakeUri.file(path);
  assert.ok(isUri(uri));
  return uri;
}

/** An open text document, of which the live API reads nothing. */
export function fakeTextDocument() {
  const document: unknown = {};
  assert.ok(isTextDocument(document));
  return document;
}

class FakeOutputChannel {
  readonly name: string;
  #lines: string[] = [];
  #disposed = false;
  constructor(name: string) {
    this.name = name;
  }
  get lines() {
    return this.#lines;
  }
  get disposed() {
    return this.#disposed;
  }
  appendLine(line: string) {
    this.#lines.push(line);
  }
  dispose() {
    this.#disposed = true;
  }
}

/** A namespace kept as a class instance with #private fields: its methods live on the prototype. */
class FakeCommands {
  #commands = new Map<string, (...args: unknown[]) => unknown>();
  registerCommand(id: string, callback: (...args: unknown[]) => unknown) {
    if (this.#commands.has(id)) {
      throw new Error(`command '${id}' already exists`);
    }

    this.#commands.set(id, callback);
    return new Disposable(() => this.#commands.delete(id));
  }
  executeCommand(id: string, ...args: unknown[]) {
    return this.#commands.get(id)?.(...args);
  }
}

/** VS Code's side, with frozen namespaces like the extension host's. */
export function createFakeVscode() {
  const providers = new Map<string, vscode.WebviewViewProvider>();
  const themeChanged = new EventEmitter<unknown>();
  const tabsChanged = new EventEmitter<unknown>();
  const disposals: string[] = [];
  const editors = new Map<string, unknown>();
  /** The provider VS Code holds for a view type, which `isKind` must recognize. */
  function editorOf<Provider>({ viewType, isKind }: EditorSearch<Provider>) {
    const provider = editors.get(viewType);
    assert.ok(isKind(provider), `no such editor is registered for ${viewType}`);
    return provider;
  }
  const channels: FakeOutputChannel[] = [];
  const terminals: ReturnType<typeof fakeTerminal>[] = [];
  const collections: ReturnType<typeof fakeDiagnosticCollection>[] = [];
  const boxes: ReturnType<typeof fakeQuickInput>[] = [];
  function opened(box: ReturnType<typeof fakeQuickInput>) {
    boxes.push(box);
    return box;
  }
  const languageStatus = fakeLanguageStatus();
  const token = {
    isCancellationRequested: false,
    onCancellationRequested: () => new Disposable(() => {})
  };
  const window = Object.freeze({
    onDidChangeActiveColorTheme: themeChanged.event,
    tabGroups: Object.freeze({
      onDidChangeTabs: tabsChanged.event,
      all: []
    }),
    createQuickPick: () => opened(fakeQuickInput()),
    createInputBox: () => opened(fakeQuickInput()),
    createTextEditorDecorationType: (options: vscode.DecorationRenderOptions) =>
      fakeDecorationType({
        options,
        disposals
      }),
    createStatusBarItem: (id: string) => ({
      show() {},
      hide() {},
      dispose() {
        disposals.push(id);
      }
    }),
    /** A disposable the live API keeps no longer than its generation. */
    createThing: (id: string) => ({
      dispose() {
        disposals.push(id);

        if (id === FAILING_ITEM) {
          throw DISPOSE_FAILURE;
        }
      }
    }),
    createTerminal(nameOrOptions?: string | Partial<vscode.TerminalOptions & vscode.ExtensionTerminalOptions>) {
      const terminal = fakeTerminal(typeof nameOrOptions === "string" ? { name: nameOrOptions } : nameOrOptions);
      terminals.push(terminal);
      return terminal;
    },
    createOutputChannel(name: string) {
      const channel = new FakeOutputChannel(name);
      channels.push(channel);
      return channel;
    },
    registerCustomEditorProvider(viewType: string, provider: unknown) {
      if (editors.has(viewType)) {
        throw new Error(`Provider for viewType:${viewType} already registered`);
      }

      editors.set(viewType, provider);
      return new Disposable(() => editors.delete(viewType));
    },
    registerWebviewViewProvider(viewType: string, provider: vscode.WebviewViewProvider) {
      if (providers.has(viewType)) {
        throw new Error(`View provider for '${viewType}' already registered`);
      }

      providers.set(viewType, provider);
      return new Disposable(() => providers.delete(viewType));
    }
  });
  const module = Object.freeze({
    version: "1.105.0",
    window,
    languages: Object.freeze({
      createLanguageStatusItem: languageStatus.create,
      createDiagnosticCollection(name?: string) {
        const collection = fakeDiagnosticCollection(name);
        collections.push(collection);
        return collection;
      }
    }),
    commands: Object.freeze(new FakeCommands()),
    Disposable,
    EventEmitter,
    Uri: FakeUri,
    ViewColumn: Object.freeze({
      One: 1,
      Two: 2
    })
  });
  return {
    module,
    providers,
    editors,
    textEditor: (viewType: string) =>
      editorOf({
        viewType,
        isKind: isTextEditor
      }),
    readonlyEditor: (viewType: string) =>
      editorOf({
        viewType,
        isKind: isReadonlyEditor
      }),
    editableEditor: (viewType: string) =>
      editorOf({
        viewType,
        isKind: isEditableEditor
      }),
    token,
    themeChanged,
    tabsChanged,
    disposals,
    channels,
    terminals,
    collections,
    boxes,
    languageStatusItems: languageStatus.items,
    /** VS Code showing a view: resolves it with the provider registered for its type. */
    async showView(viewType: string) {
      const view = new FakeWebviewView(viewType);
      await providers.get(viewType)?.resolveWebviewView(view, { state: undefined }, token);
      return view;
    }
  };
}
