// `vscode-svelte/window` in a page against the bridge `showPage` runs, joined as VS Code joins them: each side's
// messages cross as copies
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Webview } from "vscode";

import { PAGE_RELOAD_MARKER, PAGE_RELOAD_MESSAGE } from "#shared/protocol.ts";
import { fakeEditor, useFakeVscode } from "#testing/window/fake-vscode-module.ts";
import type { WindowAllowance } from "#webview/window/host/allowance.ts";

useFakeVscode();
const { createWindowBridge } = await import("./host/bridge.ts");
const { commands, env, ProgressLocation, window: pageWindow } = await import("./window.ts");

const ALLOW_ALL: WindowAllowance = {
  methods: [
    "window.showQuickPick",
    "window.showInputBox",
    "window.showInformationMessage",
    "window.withProgress",
    "env.clipboard.readText",
    "env.clipboard.writeText",
    "env.openExternal"
  ],
  commands: ["example.allowed"]
};

/** The globals, where VS Code defines a page's window and webview API. */
const GLOBALS: Record<string, unknown> = globalThis;
const page = new EventTarget();
const PAGE_HTML = "<!doctype html>";
let bridge = createBridge(ALLOW_ALL);

GLOBALS["window"] = page;
GLOBALS["acquireVsCodeApi"] = () => ({
  postMessage: (message: unknown) => bridge.receive(structuredClone(message))
});

function createBridge(allow: WindowAllowance) {
  const webview: Pick<Webview, "html" | "postMessage"> = {
    html: PAGE_HTML,
    async postMessage(message: unknown) {
      page.dispatchEvent(new MessageEvent("message", { data: structuredClone(message) }));
      return true;
    }
  };
  return createWindowBridge({
    webview,
    allow
  });
}

beforeEach(() => {
  bridge.dispose();
  bridge = createBridge(ALLOW_ALL);
  fakeEditor.calls.length = 0;
  fakeEditor.answers.clear();
});

test("nothing is allowed by default", async () => {
  bridge = createBridge({});
  await assert.rejects(pageWindow.showInputBox(), /may not call window\.showInputBox/);
  await assert.rejects(env.clipboard.readText(), /may not call/);
  await assert.rejects(commands.executeCommand("example.allowed"), /may not run/);
  assert.deepEqual(fakeEditor.calls, []);
});

test("only the allowed commands run", async () => {
  fakeEditor.answers.set("executeCommand", () => 7);
  assert.equal(await commands.executeCommand("example.allowed", "a"), 7);
  await assert.rejects(commands.executeCommand("workbench.action.terminal.new"), /may not run/);
  assert.equal(fakeEditor.calls.length, 1);
});

test("openExternal opens only allowed schemes, and never a command URI", async () => {
  fakeEditor.answers.set("openExternal", () => true);
  assert.equal(await env.openExternal("https://example.test"), true);
  for (const target of ["command:example.allowed", "file:///etc/passwd", "http://example.test"]) {
    await assert.rejects(env.openExternal(target), /may not open/);
  }
  bridge = createBridge({
    methods: ["env.openExternal"],
    externalSchemes: ["command"]
  });
  await assert.rejects(env.openExternal("command:example.allowed"), /may not open/);
  assert.equal(fakeEditor.calls.length, 1);
});

test("a quick pick answers with the page's own items", async () => {
  const items = [
    {
      label: "one",
      value: 1
    },
    {
      label: "two",
      value: 2
    }
  ];
  fakeEditor.answers.set("showQuickPick", (offered: unknown[]) => offered[1]);
  assert.equal(await pageWindow.showQuickPick(items), items[1]);
  fakeEditor.answers.set("showQuickPick", (offered: unknown[]) => offered);
  assert.deepEqual(await pageWindow.showQuickPick(["a", "b"], { canPickMany: true }), ["a", "b"]);
  fakeEditor.answers.clear();
  assert.equal(await pageWindow.showQuickPick(items), undefined);
});

test("a message answers with the chosen item and shows no links", async () => {
  fakeEditor.answers.set("showInformationMessage", (_message: string, _options: object, first: object) => first);
  const choice = await pageWindow.showInformationMessage("[run](command:x)", "Yes", "No");
  assert.equal(choice, "Yes");
  assert.equal(fakeEditor.calls[0]?.args[0], "[run] (command:x)");
});

test("arguments of the wrong shape are rejected before VS Code sees them", async () => {
  const wrong: Record<string, unknown> = { title: 4 };
  await assert.rejects(pageWindow.showInputBox(wrong), /does not accept/);
  assert.deepEqual(fakeEditor.calls, []);
});

test("an error of VS Code rejects the call", async () => {
  fakeEditor.answers.set("readText", () => Promise.reject(new Error("no clipboard")));
  await assert.rejects(env.clipboard.readText(), /no clipboard/);
});

test("disposing the bridge, as a host swap does, settles pending calls and cancels their UI", async () => {
  let isCancelled = false;
  fakeEditor.answers.set(
    "showInputBox",
    (_options: object, token: { onCancellationRequested: (listener: () => void) => void }) => {
      token.onCancellationRequested(() => (isCancelled = true));
      return new Promise(() => undefined);
    }
  );
  const pending = pageWindow.showInputBox();
  await setImmediate();
  bridge.dispose();
  await assert.rejects(pending, /stopped answering/);
  assert.equal(isCancelled, true);
});

/** VS Code's `withProgress`, keeping what the task reports. */
function showProgress(reports: unknown[]) {
  const token = { onCancellationRequested: () => undefined };
  return (_options: object, task: (progress: object, token: object) => Promise<void>) =>
    task({ report: (value: unknown) => reports.push(value) }, token);
}

test("a progress lasts as long as the page's task and takes its reports", async () => {
  const reports: unknown[] = [];
  fakeEditor.answers.set("withProgress", showProgress(reports));
  const result = await pageWindow.withProgress({ location: ProgressLocation.Notification }, async progress => {
    progress.report({ message: "half" });
    return "done";
  });
  assert.equal(result, "done");
  assert.deepEqual(reports, [{ message: "half" }]);
});

test("a host swap during a progress cancels the task's token", async () => {
  fakeEditor.answers.set("withProgress", showProgress([]));
  await pageWindow.withProgress({ location: ProgressLocation.Window }, async (_progress, token) => {
    const cancelled = new Promise<void>(resolve => token.onCancellationRequested(resolve));
    bridge.dispose();
    await cancelled;
    assert.equal(token.isCancellationRequested, true);
  });
});

test("a refused progress never runs the task", async () => {
  bridge = createBridge({});
  let isRun = false;
  const progress = pageWindow.withProgress({ location: ProgressLocation.Window }, async () => (isRun = true));
  await assert.rejects(progress, /may not call/);
  assert.equal(isRun, false);
});

test("the bridge takes window calls only, so an extension's own shell keeps its other messages", () => {
  assert.equal(bridge.receive({ type: "ready" }), false);
  assert.equal(
    bridge.receive({
      vscodeSvelteWindow: {}
    }),
    true
  );
});

test("a development page's reload changes its HTML by a numbered mark, so VS Code loads it again", () => {
  const webview = {
    html: PAGE_HTML,
    postMessage: async () => true
  };
  const reloading = createWindowBridge({
    webview,
    allow: {}
  });
  const request = { [PAGE_RELOAD_MESSAGE]: true };

  assert.equal(reloading.receive(request), true);
  assert.equal(webview.html, `${PAGE_HTML}${PAGE_RELOAD_MARKER}1-->`);
  reloading.receive(request);
  assert.equal(webview.html, `${PAGE_HTML}${PAGE_RELOAD_MARKER}2-->`);
});
