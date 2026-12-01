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
  return async (...args: never[]) => {
    fakeEditor.calls.push({
      method,
      args
    });
    return fakeEditor.answers.get(method)?.(...args);
  };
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
  window: Object.fromEntries(NAMES.map(name => [name, recorded(name)])),
  env: {
    openExternal: recorded("openExternal"),
    clipboard: {
      readText: recorded("readText"),
      writeText: recorded("writeText")
    }
  },
  commands: {
    executeCommand: recorded("executeCommand")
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
