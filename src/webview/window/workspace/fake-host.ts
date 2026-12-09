// A page joined to the bridge as VS Code joins them, over a fake VS Code with a workspace, and the means to swap the
// host under the page as the development loader does
import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";

import type { Webview } from "vscode";

import { HOST_SWAP_MESSAGE } from "#shared/protocol.ts";
import { fakeEditor, useFakeVscode } from "#testing/window/fake-vscode-module.ts";
import type { WindowAllowance } from "#webview/window/host/allowance.ts";
import { BATCH_MILLISECONDS } from "#webview/window/host/watching/batch.ts";

/** The globals: the fake `vscode`, and where VS Code defines a page's window and webview API. */
const GLOBALS: Record<string, unknown> = globalThis;

/** An event of the fake, which says how many listen. */
function emitter() {
  const listeners = new Set<(value: unknown) => void>();
  return {
    listeners,
    event(listener: (value: unknown) => void) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    fire(value: unknown) {
      for (const listener of listeners) {
        listener(value);
      }
    }
  };
}

function uriOf(path: string) {
  return {
    path,
    toString: () => `file://${path}`
  };
}

/** The fake's workspace and events, added to the shared fake `vscode` before the modules under test link to it. */
function extendFakeVscode() {
  useFakeVscode();
  const configurationChanged = emitter();
  const editorChanged = emitter();
  const themeChanged = emitter();
  /** A watcher's events; only creation is fired, and counted. */
  const fileCreated = emitter();
  const quiet = emitter();
  /** What the page wrote: each file's text and each setting's value. */
  const written = new Map<string, unknown>();
  /** The paths in the fake workspace folder that are links, and those that are files. */
  const links = new Set(["/root/docs/link"]);
  const files = new Set(["/root/docs/a.md", "/root/docs/big", "/root/docs/link/secret", "/root/secret"]);
  const read: string[] = [];
  /** The file changes the page asked of the fake filesystem, as `verb path` or `verb from to`. */
  const changes: string[] = [];

  const fakeWorkspace = {
    workspaceFolders: [
      {
        name: "root",
        uri: uriOf("/root")
      }
    ],
    onDidChangeConfiguration: configurationChanged.event,
    getConfiguration: () => ({
      get: (setting: string) => `value of ${setting}`,
      async update(setting: string, value: unknown) {
        written.set(setting, value);
      }
    }),
    createFileSystemWatcher: () => ({
      onDidCreate: fileCreated.event,
      onDidChange: quiet.event,
      onDidDelete: quiet.event,
      dispose: () => undefined
    }),
    fs: {
      async stat({ path }: { path: string }) {
        const isMissing = path.endsWith("new.md") || path.includes("/made");
        if (isMissing) {
          throw new Error("ENOENT");
        }

        const type = files.has(path) ? 1 : 2;
        return {
          type: links.has(path) ? type | 64 : type,
          size: path.endsWith("big") ? 10_000_000 : 4,
          ctime: 1,
          mtime: 2
        };
      },
      async writeFile({ path }: { path: string }, bytes: Uint8Array) {
        written.set(path, new TextDecoder().decode(bytes));
      },
      async createDirectory({ path }: { path: string }) {
        changes.push(`mkdir ${path}`);
      },
      async delete({ path }: { path: string }, options: { recursive: boolean; useTrash: boolean }) {
        changes.push(`delete ${path} ${options.recursive} ${options.useTrash}`);
      },
      async rename(from: { path: string }, to: { path: string }, options: { overwrite: boolean }) {
        changes.push(`rename ${from.path} ${to.path} ${options.overwrite}`);
      },
      async copy(from: { path: string }, to: { path: string }, options: { overwrite: boolean }) {
        changes.push(`copy ${from.path} ${to.path} ${options.overwrite}`);
      },
      async readFile({ path }: { path: string }) {
        read.push(path);
        return new TextEncoder().encode("text");
      },
      async readDirectory({ path }: { path: string }) {
        read.push(path);
        return [["a.md", 1]];
      }
    }
  };

  // What the shared fake lacks, added before the modules under test link against it
  const fake = GLOBALS["vscodeSvelteFakeVscode"];
  assert.ok(typeof fake === "object" && fake !== null && "window" in fake && "Uri" in fake);
  assert.ok("env" in fake && typeof fake.env === "object" && fake.env !== null);
  const { window: fakeWindowValue, Uri: fakeUri, env: fakeEnv } = fake;
  assert.ok(
    typeof fakeWindowValue === "object" && fakeWindowValue !== null && typeof fakeUri === "object" && fakeUri !== null
  );
  Object.assign(fakeEnv, {
    language: "en",
    appName: "Visual Studio Code",
    uiKind: 1
  });
  const fakeWindow: object = fakeWindowValue;
  Object.assign(fakeUri, {
    joinPath: (base: { path: string }, ...names: string[]) => uriOf([base.path, ...names].join("/"))
  });
  Object.assign(fakeWindow, {
    onDidChangeActiveTextEditor: editorChanged.event,
    onDidChangeActiveColorTheme: themeChanged.event,
    activeColorTheme: {
      kind: 2
    },
    async showWorkspaceFolderPick() {
      return {
        name: "root",
        index: 0,
        uri: uriOf("/root")
      };
    },
    async showTextDocument(...args: unknown[]) {
      fakeEditor.calls.push({
        method: "showTextDocument",
        args
      });
    }
  });
  Object.assign(fake, {
    Range: class {
      readonly places: number[];
      constructor(...places: number[]) {
        this.places = places;
      }
    },
    RelativePattern: class {},
    Disposable: {
      from: (...items: { dispose(): unknown }[]) => ({
        dispose() {
          for (const item of items) {
            item.dispose();
          }
        }
      })
    },
    workspace: fakeWorkspace
  });
  return {
    configurationChanged,
    editorChanged,
    themeChanged,
    fileCreated,
    files,
    read,
    written,
    changes,
    fakeWindow
  };
}

const ALLOW: WindowAllowance = {
  methods: ["window.activeTextEditor", "window.showTextDocument"],
  events: ["window.onDidChangeActiveTextEditor", "window.onDidChangeActiveColorTheme"],
  configuration: ["editor", "files.eol"],
  files: ["docs"]
};

/** Waits until what the host gathers into one burst of events, as file changes are, has reached the page. */
export function afterBurst() {
  return setTimeout(BATCH_MILLISECONDS * 2);
}

export const EDITOR = {
  document: {
    uri: uriOf("/root/docs/a.md"),
    languageId: "markdown",
    getText: () => "picked"
  },
  selection: {
    start: {
      line: 0,
      character: 0
    },
    end: {
      line: 0,
      character: 6
    }
  }
};

/** Joins a page to the bridge over the extended fake; a test file calls it once. */
export async function createFakeHost() {
  const fakes = extendFakeVscode();
  const { createWindowBridge } = await import("#webview/window/host/bridge.ts");
  const { commands, env, window: pageWindow, workspace } = await import("#webview/window/window.ts");

  const page = new EventTarget();
  /** What the page posted. */
  const sent: unknown[] = [];
  /** The host that listens; none between the old generation and the new one. */
  let bridge: ReturnType<typeof createWindowBridge> | undefined;

  GLOBALS["window"] = page;
  GLOBALS["acquireVsCodeApi"] = () => ({
    postMessage(message: unknown) {
      sent.push(message);
      bridge?.receive(structuredClone(message));
    }
  });

  function toPage(data: unknown) {
    page.dispatchEvent(new MessageEvent("message", { data: structuredClone(data) }));
  }

  /** The old generation goes, its bridge with it, and takes nothing more. */
  function stopHost() {
    bridge?.dispose();
    bridge = undefined;
  }

  /** A new generation's bridge, of which the page has not heard yet. */
  function startHost(allow: WindowAllowance = ALLOW) {
    stopHost();
    const webview: Pick<Webview, "postMessage"> = {
      async postMessage(message: unknown) {
        toPage(message);
        return true;
      }
    };
    bridge = createWindowBridge({
      webview,
      allow
    });
    return bridge;
  }

  /** What the loader posts once the new generation has re-resolved the view. */
  function announceSwap() {
    toPage({ [HOST_SWAP_MESSAGE]: true });
  }

  function swapHost(allow: WindowAllowance = ALLOW) {
    startHost(allow);
    announceSwap();
  }

  function listenerCount() {
    const { configurationChanged, editorChanged, themeChanged, fileCreated } = fakes;
    return (
      configurationChanged.listeners.size +
      editorChanged.listeners.size +
      themeChanged.listeners.size +
      fileCreated.listeners.size
    );
  }

  return {
    ...fakes,
    commands,
    env,
    pageWindow,
    workspace,
    sent,
    startHost,
    stopHost,
    announceSwap,
    swapHost,
    listenerCount
  };
}
