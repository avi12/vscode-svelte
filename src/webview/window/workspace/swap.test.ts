import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { fakeEditor } from "#testing/window/fake-vscode-module.ts";
// Every call and event of `vscode-svelte/window` across a host swap and a page component swap
import { hostFetch } from "#webview/window/fetch.ts";
import type { WindowAllowance } from "#webview/window/host/allowance.ts";
import { ProgressLocation, WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";
import type { WindowEvent, WindowMethod } from "#webview/window/schema/names.ts";
import type { Subscription } from "#webview/window/window.ts";

import { afterBurst, createFakeHost, EDITOR } from "./fake-host.ts";

const {
  announceSwap,
  commands,
  configurationChanged,
  editorChanged,
  env,
  fileCreated,
  listenerCount,
  pageWindow,
  sent,
  startHost,
  stopHost,
  swapHost,
  themeChanged,
  workspace
} = await createFakeHost();

const ALLOW_EVERYTHING: WindowAllowance = {
  methods: [
    "window.showQuickPick",
    "window.showInputBox",
    "window.showInformationMessage",
    "window.showWarningMessage",
    "window.showErrorMessage",
    "window.showOpenDialog",
    "window.showSaveDialog",
    "window.withProgress",
    "window.activeTextEditor",
    "window.showTextDocument",
    "window.showWorkspaceFolderPick",
    "window.activeColorTheme",
    "env.language",
    "env.appName",
    "env.uiKind",
    "env.clipboard.readText",
    "env.clipboard.writeText",
    "env.openExternal"
  ],
  events: ["window.onDidChangeActiveTextEditor", "window.onDidChangeActiveColorTheme"],
  commands: ["example.allowed"],
  configuration: ["editor"],
  writableConfiguration: ["editor"],
  files: ["docs"],
  writableFiles: ["docs"],
  fetchOrigins: ["https://example.test"]
};

// The host's own `fetch` answers from here, never from the network
globalThis.fetch = async (input: RequestInfo | URL) => {
  const answer = new Response("ok");
  Object.defineProperty(answer, "url", { value: String(input) });
  return answer;
};

/** One call of each method; the type makes a new method fail to compile until it is here. */
const CALLS: Record<WindowMethod, () => Promise<unknown>> = {
  [WINDOW_METHOD.SHOW_QUICK_PICK]: () => pageWindow.showQuickPick(["a"]),
  [WINDOW_METHOD.SHOW_INPUT_BOX]: () => pageWindow.showInputBox(),
  [WINDOW_METHOD.SHOW_INFORMATION_MESSAGE]: () => pageWindow.showInformationMessage("a"),
  [WINDOW_METHOD.SHOW_WARNING_MESSAGE]: () => pageWindow.showWarningMessage("a"),
  [WINDOW_METHOD.SHOW_ERROR_MESSAGE]: () => pageWindow.showErrorMessage("a"),
  [WINDOW_METHOD.SHOW_OPEN_DIALOG]: () => pageWindow.showOpenDialog(),
  [WINDOW_METHOD.SHOW_SAVE_DIALOG]: () => pageWindow.showSaveDialog(),
  [WINDOW_METHOD.WITH_PROGRESS]: () =>
    pageWindow.withProgress({ location: ProgressLocation.Window }, async () => "done"),
  [WINDOW_METHOD.ACTIVE_TEXT_EDITOR]: () => pageWindow.activeTextEditor(),
  [WINDOW_METHOD.SHOW_TEXT_DOCUMENT]: () => pageWindow.showTextDocument("docs/a.md"),
  [WINDOW_METHOD.SHOW_WORKSPACE_FOLDER_PICK]: () => pageWindow.showWorkspaceFolderPick(),
  [WINDOW_METHOD.ACTIVE_COLOR_THEME]: () => pageWindow.activeColorTheme(),
  [WINDOW_METHOD.GET_CONFIGURATION]: () => workspace.getConfiguration("editor").get("fontSize"),
  [WINDOW_METHOD.UPDATE_CONFIGURATION]: () => workspace.getConfiguration("editor").update("fontSize", 1),
  [WINDOW_METHOD.READ_FILE]: () => workspace.fs.readFile("docs/a.md"),
  [WINDOW_METHOD.READ_DIRECTORY]: () => workspace.fs.readDirectory("docs"),
  [WINDOW_METHOD.STAT]: () => workspace.fs.stat("docs/a.md"),
  [WINDOW_METHOD.WRITE_FILE]: () => workspace.fs.writeFile("docs/a.md", "text"),
  [WINDOW_METHOD.CREATE_DIRECTORY]: () => workspace.fs.createDirectory("docs/new"),
  [WINDOW_METHOD.DELETE]: () => workspace.fs.delete("docs/a.md"),
  [WINDOW_METHOD.RENAME]: () => workspace.fs.rename("docs/a.md", "docs/b.md"),
  [WINDOW_METHOD.COPY]: () => workspace.fs.copy("docs/a.md", "docs/c.md"),
  [WINDOW_METHOD.FETCH]: () =>
    hostFetch({
      url: "https://example.test/a",
      method: "GET",
      headers: []
    }),
  [WINDOW_METHOD.LANGUAGE]: () => env.language(),
  [WINDOW_METHOD.APP_NAME]: () => env.appName(),
  [WINDOW_METHOD.UI_KIND]: () => env.uiKind(),
  [WINDOW_METHOD.READ_CLIPBOARD]: () => env.clipboard.readText(),
  [WINDOW_METHOD.WRITE_CLIPBOARD]: () => env.clipboard.writeText("a"),
  [WINDOW_METHOD.OPEN_EXTERNAL]: () => env.openExternal("https://example.test"),
  [WINDOW_METHOD.EXECUTE_COMMAND]: () => commands.executeCommand("example.allowed")
};

/** How a page subscribes to an event, and how VS Code fires it once. */
interface EventCase {
  subscribe: (listener: () => void) => Subscription;
  fire: () => void;
}

/** Each event: how a page subscribes, and how VS Code fires it once. */
const EVENTS: Record<WindowEvent, EventCase> = {
  [WINDOW_EVENT.CHANGE_CONFIGURATION]: {
    subscribe: listener => workspace.onDidChangeConfiguration(["editor"], listener),
    fire: () => configurationChanged.fire({ affectsConfiguration: () => true })
  },
  [WINDOW_EVENT.CHANGE_ACTIVE_TEXT_EDITOR]: {
    subscribe: listener => pageWindow.onDidChangeActiveTextEditor(listener),
    fire: () => editorChanged.fire(EDITOR)
  },
  [WINDOW_EVENT.CHANGE_ACTIVE_COLOR_THEME]: {
    subscribe: listener => pageWindow.onDidChangeActiveColorTheme(listener),
    fire: () => themeChanged.fire({ kind: 2 })
  },
  [WINDOW_EVENT.WATCH_FILES]: {
    subscribe: listener => workspace.createFileSystemWatcher("docs", listener),
    fire: () => fileCreated.fire({ path: "/root/docs/new.md" })
  }
};

/** What the fake VS Code answers where the page expects a value. */
function answerCalls() {
  const token = { onCancellationRequested: () => undefined };
  fakeEditor.answers.set("readText", () => "text");
  fakeEditor.answers.set("openExternal", () => true);
  fakeEditor.answers.set("withProgress", (_options: object, task: (progress: object, token: object) => unknown) =>
    task({ report: () => undefined }, token)
  );
}

/** Some calls post only once they have awaited their arguments. */
async function posted() {
  while (sent.length === 0) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  sent.length = 0;
  startHost(ALLOW_EVERYTHING);
  fakeEditor.calls.length = 0;
  fakeEditor.answers.clear();
  answerCalls();
});

for (const [method, call] of Object.entries(CALLS)) {
  test(`${method} settles when the host is swapped under it, and works again`, async () => {
    const running = call();
    // Only what posts later is waited for: a host answers some calls within a few ticks
    if (sent.length === 0) {
      await posted();
    }

    swapHost(ALLOW_EVERYTHING);
    // A progress that had started cancels its task's token instead, and ends with the task
    await (method === WINDOW_METHOD.WITH_PROGRESS
      ? running.then(result => assert.equal(result, "done"))
      : assert.rejects(running, /stopped answering/));
    await call();
  });

  test(`${method} sent while no host listens settles after the swap`, async () => {
    stopHost();
    const lost = call();
    await posted();
    swapHost(ALLOW_EVERYTHING);
    await assert.rejects(lost, /stopped answering/);
  });
}

test("a call the new host already runs is neither rejected nor run twice by the swap's announcement", async () => {
  let answer: ((value: string) => void) | undefined;
  fakeEditor.answers.set("showInputBox", () => new Promise<string>(resolve => (answer = resolve)));
  stopHost();
  startHost(ALLOW_EVERYTHING);
  const early = pageWindow.showInputBox();
  announceSwap();
  await setImmediate();
  answer?.("typed");
  assert.equal(await early, "typed");
  assert.equal(fakeEditor.calls.length, 1);
});

for (const [event, { subscribe, fire }] of Object.entries(EVENTS)) {
  test(`${event} delivers once after host swaps, whenever it was subscribed, and leaks nothing`, async () => {
    let first = 0;
    let second = 0;
    const before = subscribe(() => first++);
    await before.ready;
    stopHost();
    assert.equal(listenerCount(), 0);
    const during = subscribe(() => second++);
    swapHost(ALLOW_EVERYTHING);
    await during.ready;
    swapHost(ALLOW_EVERYTHING);
    announceSwap();
    assert.equal(listenerCount(), 2);
    fire();
    await afterBurst();
    assert.deepEqual([first, second], [1, 1]);
    before.dispose();
    during.dispose();
    swapHost(ALLOW_EVERYTHING);
    assert.equal(listenerCount(), 0);
  });

  test(`${event} delivers once to a swapped page component`, async () => {
    const heard: number[] = [];
    /** A component's life: it subscribes when mounted and disposes when a swap unmounts it. */
    function mount(version: number) {
      return subscribe(() => heard.push(version));
    }

    let mounted = mount(1);
    await mounted.ready;
    // Swapped before the host answered, then while no host listens
    mounted.dispose();
    mounted = mount(2);
    mounted.dispose();
    stopHost();
    mounted = mount(3);
    mounted.dispose();
    mounted = mount(4);
    swapHost(ALLOW_EVERYTHING);
    await mounted.ready;
    assert.equal(listenerCount(), 1);
    fire();
    await afterBurst();
    assert.deepEqual(heard, [4]);
    mounted.dispose();
    assert.equal(listenerCount(), 0);
  });
}

test("calls of a component unmounted while they run still settle", async () => {
  // Nothing in the page cancels a call when its component goes; the host answers it as any other
  await Promise.all(Object.values(CALLS).map(call => call()));
});
