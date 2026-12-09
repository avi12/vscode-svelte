// The typed page client against the api bridge `showPage` runs, joined as VS Code joins them: each side's messages
// cross as copies. The `vscode` module is a fake the test controls
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Webview } from "vscode";

import { fakeClasses, fakeModule, FakeUri, probe } from "#testing/api/fake-module.ts";
import { useFakeVscode } from "#testing/window/fake-vscode-module.ts";
import { fakeEditor } from "#testing/window/fake-vscode-module.ts";
import { TAG_KEY } from "#webview/api/dto.ts";
import type { WindowAllowance } from "#webview/window/host/allowance.ts";

useFakeVscode();
const { createWindowBridge } = await import("#webview/window/host/bridge.ts");
const { createApiBridge } = await import("#webview/api/host/bridge.ts");
const { createApi, createCaller, createScope } = await import("#webview/api/api.ts");
const { createPort } = await import("#webview/api/page/port.ts");
const { createParityRegistry } = await import("#webview/api/page/parity.ts");

/** The globals, where VS Code defines a page's window and webview API. */
const GLOBALS: Record<string, unknown> = globalThis;
const page = new EventTarget();
let bridge = createBridge({ namespaces: ["window", "workspace"] });

GLOBALS["window"] = page;
GLOBALS["acquireVsCodeApi"] = () => ({
  postMessage: (message: unknown) => bridge.receive(structuredClone(message))
});

function webviewOf() {
  const webview: Pick<Webview, "html" | "postMessage"> = {
    html: "<!doctype html>",
    async postMessage(message: unknown) {
      page.dispatchEvent(new MessageEvent("message", { data: structuredClone(message) }));
      return true;
    }
  };
  return webview;
}

function createBridge(api: NonNullable<WindowAllowance["api"]>) {
  return createApiBridge({
    webview: webviewOf(),
    allow: api,
    module: fakeModule,
    classes: fakeClasses
  });
}

beforeEach(() => {
  bridge.dispose();
  probe.reset();
  bridge = createBridge({ namespaces: ["window", "workspace"] });
});

test("nothing is allowed by default", async () => {
  bridge = createBridge({});
  const api = createApi(createScope());
  await assert.rejects(api.window.createStatusBarItem(), /may not use window\.createStatusBarItem/);
});

test("a namespace allowance opens its members, with value classes as plain data", async () => {
  const api = createApi(createScope());
  const uri = {
    [TAG_KEY]: "Uri" as const,
    scheme: "file",
    authority: "",
    path: "/a/b.txt",
    query: "",
    fragment: ""
  };
  assert.equal(await api.workspace.asRelativePath(uri), "b.txt");
  assert.deepEqual(probe.lastArgs, [new FakeUri(uri)]);
  assert.deepEqual(await api.window.state.get(), {
    focused: true,
    active: true
  });
});

test("classes come back as tagged data, inside arrays and objects too", async () => {
  bridge = createBridge({ namespaces: ["languages", "workspace"] });
  const api = createApi(createScope());
  assert.deepEqual(await api.languages.getDiagnostics(), [
    {
      message: "m",
      range: {
        [TAG_KEY]: "Range",
        start: {
          line: 1,
          character: 2
        },
        end: {
          line: 3,
          character: 4
        }
      },
      severity: 0
    }
  ]);
  const uri = {
    [TAG_KEY]: "Uri" as const,
    scheme: "file",
    authority: "",
    path: "/w",
    query: "",
    fragment: ""
  };
  assert.deepEqual(await api.workspace.getWorkspaceFolder(uri), {
    uri,
    name: "w",
    index: 0
  });
});

test("the denylist holds under a namespace allowance", async () => {
  bridge = createBridge({ namespaces: ["window", "workspace", "authentication", "tasks", "debug"] });
  const port = createPort(createScope());
  for (const member of [
    "window.createTerminal",
    "window.onDidOpenTerminal",
    "authentication.getSession",
    "tasks.executeTask",
    "debug.startDebugging",
    "workspace.registerTextDocumentContentProvider"
  ]) {
    await assert.rejects(port.call(member), /never reachable|needs a callback/, member);
  }

  assert.deepEqual(probe.calls, []);
});

test("members with their own allowance are refused with a pointer", async () => {
  const caller = createCaller(createScope());
  await assert.rejects(caller.call("workspace.getConfiguration"), /own allowance/);
  assert.deepEqual(probe.calls, []);
});

test("the members that read documents need to be named", async () => {
  bridge = createBridge({ namespaces: ["workspace"] });
  const port = createPort(createScope());
  await assert.rejects(port.call("workspace.openTextDocument", ["x"]), /may not use/);
  bridge.dispose();
  bridge = createBridge({ members: ["workspace.openTextDocument"] });
  assert.equal(await port.call("workspace.openTextDocument", ["x"]), "opened x");
});

test("an object that is not data comes back as a handle, which calls, reads and writes", async () => {
  const api = createApi(createScope());
  const item = await api.window.createStatusBarItem();
  assert.equal(item.type, "FakeStatusBarItem");
  await item.set("text", "hello");
  assert.equal(await item.get("text"), "hello");
  await item.call("show");
  assert.equal(probe.item.isShown, true);
  await assert.rejects(
    // @ts-expect-error a handle never reaches another extension's exports
    item.get("exports"),
    /never reachable/
  );
  await assert.rejects(
    // @ts-expect-error private members are not part of the type
    item.get("_secret"),
    /never reachable/
  );
});

test("releasing a scope disposes its handles and ends its listeners", async () => {
  const scope = createScope();
  const api = createApi(scope);
  const item = await api.window.createStatusBarItem();
  const heard: unknown[] = [];
  api.window.onDidChangeWindowState(event => heard.push(event));
  await setImmediate();
  probe.state.fire({ focused: false });
  await setImmediate();
  assert.deepEqual(heard, [{ focused: false }]);

  scope.dispose();
  await setImmediate();
  assert.equal(probe.item.isDisposed, true);
  assert.equal(probe.state.listenerCount, 0);
  await assert.rejects(item.call("show"), /released/);
});

test("disposing a listener stops it, and a scope is its own", async () => {
  const first = createScope();
  const second = createScope();
  const { dispose } = createApi(first).window.onDidChangeWindowState(() => undefined);
  createApi(second).window.onDidChangeWindowState(() => undefined);
  await setImmediate();
  assert.equal(probe.state.listenerCount, 2);
  dispose();
  await setImmediate();
  assert.equal(probe.state.listenerCount, 1);
  first.dispose();
  second.dispose();
  await setImmediate();
  assert.equal(probe.state.listenerCount, 0);
});

test("a handle of one scope means nothing in another, and a handle passes back as an argument", async () => {
  bridge = createBridge({
    namespaces: ["languages"],
    members: ["workspace.openTextDocument"]
  });
  const owner = createApi(createScope());
  const other = createApi(createScope());
  const document = await owner.workspace.openTextDocument({ content: "doc" });
  assert.equal(document.type, "FakeTextDocument");
  await owner.languages.setTextDocumentLanguage(document, "ts");
  assert.deepEqual(probe.calls, ["own document"]);
  await assert.rejects(other.languages.setTextDocumentLanguage(document, "ts"), /released/);
});

test("the port serves the scoped bridge's members and the generic ones alike", async () => {
  const generic = createBridge({ namespaces: ["window"] });
  const scoped = createWindowBridge({
    webview: webviewOf(),
    allow: {
      methods: ["env.clipboard.readText"]
    }
  });
  bridge = {
    receive: message => generic.receive(message) || scoped.receive(message),
    dispose() {
      generic.dispose();
      scoped.dispose();
    }
  };
  fakeEditor.answers.set("readText", () => "clip");
  const port = createPort(createScope());
  assert.equal(await port.call("env.clipboard.readText"), "clip");
  assert.deepEqual(await port.call("window.state"), {
    focused: true,
    active: true
  });
});

test("a parity registry takes only members the table gives to a layer, once", () => {
  const registry = createParityRegistry();
  function install() {
    return {
      dispose: () => undefined,
      [Symbol.dispose]: () => undefined
    };
  }
  assert.throws(
    () =>
      registry.register({
        parity: "web-1",
        member: "window.createStatusBarItem",
        install
      }),
    /not given|another parity/
  );
  assert.throws(
    () =>
      registry.register({
        parity: "web-9",
        member: "env.clipboard",
        install
      }),
    /another parity id/
  );
  assert.throws(
    () =>
      registry.register({
        parity: "web-1",
        member: "env.nothing",
        install
      }),
    /not a member/
  );
  const remove = registry.register({
    parity: "web-1",
    member: "env.clipboard",
    install
  });
  assert.throws(
    () =>
      registry.register({
        parity: "web-1",
        member: "env.clipboard",
        install
      }),
    /bound already/
  );
  assert.equal(registry.list().length, 1);
  remove();
  assert.equal(registry.list().length, 0);
});

test("the page's types leave out what is refused", () => {
  const api = createApi(createScope());
  // @ts-expect-error a terminal is never reachable
  assert.equal(api.window.createTerminal, undefined);
  // @ts-expect-error the scoped bridge answers the clipboard
  assert.equal(api.env.clipboard, undefined);
  // @ts-expect-error authentication is never reachable
  assert.equal(api.authentication, undefined);
  assert.equal(typeof api.window.createStatusBarItem, "function");
});

test("a fake Uri carries what the host's Uri guard looks for", () => {
  const uri = new FakeUri({
    scheme: "file",
    authority: "",
    path: "/w",
    query: "",
    fragment: ""
  });
  assert.equal(uri.with(), uri);
});
