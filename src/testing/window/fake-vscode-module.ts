// Answers `import ... from "vscode"` in the tests of the host modules that import it. Call `useFakeVscode()`, then
// import the module under test with `await import(...)`: a static import would link before the hook exists
import { registerHooks } from "node:module";

/** Where the hook sends the `vscode` specifier. */
const FAKE_URL = "fake:vscode";

/** What the fake saw and what it answers; a test sets the answers and reads the calls. */
const calls: {
  method: string;
  args: unknown[];
}[] = [];

export const fakeEditor = {
  calls,
  answers: new Map<string, (...args: never[]) => unknown>()
};

/** A function of the fake API: records its arguments and gives the test's answer. */
function recorded(method: string) {
  const answer = synchronous(method);
  return async (...args: never[]) => answer(...args);
}

class CancellationTokenSource {
  readonly #listeners: (() => void)[] = [];
  readonly token = {
    isCancellationRequested: false,
    onCancellationRequested: (listener: () => void) => {
      this.#listeners.push(listener);
      return { dispose: () => undefined };
    }
  };

  cancel() {
    this.token.isCancellationRequested = true;
    for (const listener of this.#listeners) {
      listener();
    }
  }

  dispose() {
    this.#listeners.length = 0;
  }
}

/** A function that answers at once, as the ones that make a quick pick, an input box or a status bar item do. */
function synchronous(method: string) {
  return (...args: never[]) => {
    fakeEditor.calls.push({
      method,
      args
    });
    return fakeEditor.answers.get(method)?.(...args);
  };
}

/** A class that keeps what it was made with, as the value classes of VS Code do. */
class Value {
  readonly [key: string]: unknown;
  constructor(...args: unknown[]) {
    Object.assign(this, { args });
  }
}

class EventEmitter<T> {
  readonly #listeners: ((value: T) => void)[] = [];
  readonly event = (listener: (value: T) => void) => {
    this.#listeners.push(listener);
    return { dispose: () => undefined };
  };
  fire(value: T) {
    for (const listener of this.#listeners) {
      listener(value);
    }
  }
  dispose() {
    this.#listeners.length = 0;
  }
}

/** VS Code's `MarkdownString`: the text, and the two switches the surfaces set. */
class MarkdownString {
  constructor(value: string, isThemed: boolean) {
    Object.assign(this, {
      value,
      supportThemeIcons: isThemed,
      supportHtml: true,
      isTrusted: undefined
    });
  }
}

/** VS Code's `TreeItem`: the label and how it collapses; the rest is set on it. */
class TreeItem {
  constructor(label: string, collapsibleState: number) {
    Object.assign(this, {
      label,
      collapsibleState
    });
  }
}

const NAMES = [
  "showQuickPick",
  "showInputBox",
  "showInformationMessage",
  "showWarningMessage",
  "showErrorMessage",
  "showOpenDialog",
  "showSaveDialog",
  "withProgress"
];

const FAKE_VSCODE = {
  CancellationTokenSource,
  Uri: {
    parse(value: string) {
      const [scheme] = value.split(":");
      return {
        scheme,
        toString: () => value
      };
    }
  },
  Range: Value,
  ThemeIcon: Value,
  ThemeColor: Value,
  EventEmitter,
  MarkdownString,
  TreeItem,
  TreeItemCheckboxState: {
    Unchecked: 0,
    Checked: 1
  },
  TreeItemCollapsibleState: {
    None: 0,
    Collapsed: 1,
    Expanded: 2
  },
  QuickPickItemKind: {
    Separator: -1,
    Default: 0
  },
  InputBoxValidationSeverity: {
    Info: 1,
    Warning: 2,
    Error: 3
  },
  ProgressLocation: {
    SourceControl: 1,
    Window: 10,
    Notification: 15
  },
  CommentMode: {
    Editing: 0,
    Preview: 1
  },
  CommentThreadCollapsibleState: {
    Collapsed: 0,
    Expanded: 1
  },
  UIKind: {
    Desktop: 1,
    Web: 2
  },
  TerminalLocation: {
    Panel: 1,
    Editor: 2
  },
  workspace: {},
  comments: {
    createCommentController: synchronous("createCommentController")
  },
  window: {
    ...Object.fromEntries(NAMES.map(name => [name, recorded(name)])),
    createQuickPick: synchronous("createQuickPick"),
    createInputBox: synchronous("createInputBox"),
    createWebviewTextEditorInset: synchronous("createWebviewTextEditorInset"),
    onDidChangeTextEditorVisibleRanges: synchronous("onDidChangeTextEditorVisibleRanges")
  },
  env: {
    openExternal: recorded("openExternal"),
    clipboard: {
      readText: recorded("readText"),
      writeText: recorded("writeText")
    }
  },
  commands: {
    executeCommand: recorded("executeCommand"),
    registerCommand: synchronous("registerCommand")
  }
};

/** The global the fake module's source reads the fake from. */
const GLOBAL_NAME = "vscodeSvelteFakeVscode";

/** Makes `vscode` importable in this process; call it before importing the module under test. */
export function useFakeVscode() {
  Object.assign(globalThis, { [GLOBAL_NAME]: FAKE_VSCODE });
  registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier === "vscode"
        ? {
            url: FAKE_URL,
            shortCircuit: true
          }
        : nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url !== FAKE_URL) {
        return nextLoad(url, context);
      }

      const source = Object.keys(FAKE_VSCODE)
        .map(name => `export const ${name} = globalThis.${GLOBAL_NAME}.${name};`)
        .join("\n");
      return {
        format: "module",
        source,
        shortCircuit: true
      };
    }
  });
}
