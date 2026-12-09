// A `vscode` module for the api bridge's tests: the namespaces and value classes the tests reach, with the one live
// object (a status bar item) and the one event (the window state) a handle and a subscription need
import type { ApiModule } from "#webview/api/host/dispatch.ts";
import type { ValueClasses } from "#webview/api/host/marshal.ts";

/** A `Uri`, recognised by shape, as the real one is across extension hosts. */
export class FakeUri {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;
  readonly fsPath: string;

  constructor({
    scheme,
    authority,
    path,
    query,
    fragment
  }: Record<"scheme" | "authority" | "path" | "query" | "fragment", string>) {
    this.scheme = scheme;
    this.authority = authority;
    this.path = path;
    this.query = query;
    this.fragment = fragment;
    this.fsPath = path;
  }

  /** What the host's `Uri` guard looks for in a real `Uri`, so a stand-in must have it. */
  with() {
    return this;
  }
}

/** A `Position`. */
class FakePosition {
  readonly line: number;
  readonly character: number;

  constructor(line: number, character: number) {
    this.line = line;
    this.character = character;
  }
}

/** A `Range`. */
class FakeRange {
  readonly start: FakePosition;
  readonly end: FakePosition;

  constructor(start: FakePosition, end: FakePosition) {
    this.start = start;
    this.end = end;
  }
}

class FakeSelection extends FakeRange {
  get anchor() {
    return this.start;
  }

  get active() {
    return this.end;
  }
}

class FakeLocation {
  readonly uri: FakeUri;
  readonly range: FakeRange;

  constructor(uri: FakeUri, range: FakeRange) {
    this.uri = uri;
    this.range = range;
  }
}

/** The marshalling's view of the fake classes, which a test passes in place of VS Code's. */
export const fakeClasses: ValueClasses = {
  uri: parts => new FakeUri(parts),
  position: (line, character) => new FakePosition(line, character),
  range: (start, end) =>
    new FakeRange(new FakePosition(start.line, start.character), new FakePosition(end.line, end.character)),
  selection: (anchor, active) =>
    new FakeSelection(new FakePosition(anchor.line, anchor.character), new FakePosition(active.line, active.character)),
  location: (uri, range) =>
    new FakeLocation(
      new FakeUri(uri),
      new FakeRange(
        new FakePosition(range.start.line, range.start.character),
        new FakePosition(range.end.line, range.end.character)
      )
    ),
  isPosition: (value): value is FakePosition => value instanceof FakePosition,
  isRange: (value): value is FakeRange => value instanceof FakeRange,
  isSelection: (value): value is FakeSelection => value instanceof FakeSelection,
  isLocation: (value): value is FakeLocation => value instanceof FakeLocation
};

class FakeEmitter {
  readonly #listeners = new Set<(event: unknown) => void>();

  readonly event = (listener: (event: unknown) => void) => {
    this.#listeners.add(listener);
    return { dispose: () => this.#listeners.delete(listener) };
  };

  get listenerCount() {
    return this.#listeners.size;
  }

  fire(event: unknown) {
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}

class FakeStatusBarItem {
  text = "";
  isShown = false;
  isDisposed = false;
  readonly ["_secret"] = "hidden";
  exports = "other extension's code";

  show() {
    this.isShown = true;
  }

  dispose() {
    this.isDisposed = true;
  }
}

class FakeTextDocument {
  languageId = "plaintext";
  getText() {
    return "text";
  }
}

const probeCalls: string[] = [];
const probeArgs: unknown[] = [];

/** What the fake saw, and its live pieces; `reset` makes them anew. */
export const probe = {
  calls: probeCalls,
  lastArgs: probeArgs,
  item: new FakeStatusBarItem(),
  document: new FakeTextDocument(),
  state: new FakeEmitter(),
  reset() {
    probe.calls.length = 0;
    probe.lastArgs = [];
    probe.item = new FakeStatusBarItem();
    probe.document = new FakeTextDocument();
    probe.state = new FakeEmitter();
  }
};

function recorded(name: string) {
  return (...args: unknown[]) => {
    probe.calls.push(name);
    probe.lastArgs = args;
  };
}

/** The namespaces, as `import * as vscode from "vscode"` gives them. */
export const fakeModule: ApiModule = {
  window: {
    get state() {
      return {
        focused: true,
        active: true
      };
    },
    createStatusBarItem: () => probe.item,
    get onDidChangeWindowState() {
      return probe.state.event;
    },
    createTerminal: recorded("createTerminal"),
    onDidOpenTerminal: recorded("onDidOpenTerminal")
  },
  workspace: {
    asRelativePath(uri: FakeUri) {
      probe.lastArgs = [uri];
      return uri.path.split("/").pop();
    },
    getWorkspaceFolder: () => ({
      uri: new FakeUri({
        scheme: "file",
        authority: "",
        path: "/w",
        query: "",
        fragment: ""
      }),
      name: "w",
      index: 0
    }),
    openTextDocument: (argument: unknown) => (argument === "x" ? "opened x" : probe.document),
    registerTextDocumentContentProvider: recorded("registerTextDocumentContentProvider"),
    getConfiguration: recorded("getConfiguration")
  },
  languages: {
    getDiagnostics: () => [
      {
        message: "m",
        range: new FakeRange(new FakePosition(1, 2), new FakePosition(3, 4)),
        severity: 0
      }
    ],
    setTextDocumentLanguage(document: unknown, languageId: string) {
      probe.lastArgs = [document, languageId];
      probe.calls.push(document === probe.document ? "own document" : "foreign document");
      return document;
    }
  },
  authentication: {
    getSession: recorded("getSession")
  },
  tasks: {
    executeTask: recorded("executeTask")
  },
  debug: {
    startDebugging: recorded("startDebugging")
  }
};
