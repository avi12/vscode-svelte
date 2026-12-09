import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { fakeEditor } from "#testing/window/fake-vscode-module.ts";
// The workspace, editor and event calls of `vscode-svelte/window`, from a page to a fake VS Code
import { hostFetch } from "#webview/window/fetch.ts";

import { afterBurst, createFakeHost, EDITOR } from "./fake-host.ts";

const {
  configurationChanged,
  editorChanged,
  env,
  fileCreated,
  fakeWindow,
  listenerCount,
  pageWindow,
  read,
  startHost,
  themeChanged,
  workspace,
  written,
  changes
} = await createFakeHost();

beforeEach(() => {
  startHost();
  fakeEditor.calls.length = 0;
  read.length = 0;
  written.clear();
  changes.length = 0;
});

test("nothing of the workspace or the editors is allowed by default", async context => {
  context.mock.method(console, "warn", () => undefined);
  startHost({});
  await assert.rejects(workspace.getConfiguration("editor").get("fontSize"), /may not read the setting/);
  await assert.rejects(workspace.fs.readFile("docs/a.md"), /may not read/);
  await assert.rejects(workspace.fs.readDirectory(""), /may not read/);
  await assert.rejects(pageWindow.activeTextEditor(), /may not call/);
  await assert.rejects(pageWindow.showTextDocument("docs/a.md"), /may not call/);
  for (const subscription of [
    workspace.onDidChangeConfiguration(["editor"], () => undefined),
    pageWindow.onDidChangeActiveTextEditor(() => undefined),
    pageWindow.onDidChangeActiveColorTheme(() => undefined)
  ]) {
    await assert.rejects(subscription.ready, /may not/);
  }
  assert.equal(listenerCount(), 0);
  assert.deepEqual(read, []);
});

test("only the covered settings are read and watched", async context => {
  context.mock.method(console, "warn", () => undefined);
  assert.equal(await workspace.getConfiguration("editor").get("fontSize"), "value of editor.fontSize");
  assert.equal(await workspace.getConfiguration().get("files.eol"), "value of files.eol");
  for (const setting of ["editorial", "files", "files.exclude"]) {
    await assert.rejects(workspace.getConfiguration().get(setting), /may not read/);
  }
  await assert.rejects(workspace.getConfiguration().get("editor..x"), /does not accept/);
  const watching = workspace.onDidChangeConfiguration(["editor.fontSize", "http.proxy"], () => undefined);
  await assert.rejects(watching.ready, /may not read the setting "http.proxy"/);
  assert.equal(listenerCount(), 0);
});

test("covered files are read and listed", async () => {
  assert.equal(await workspace.fs.readFile("docs/a.md"), "text");
  assert.deepEqual(await workspace.fs.readDirectory("docs", { folder: "root" }), [["a.md", 1]]);
  await assert.rejects(workspace.fs.readFile("secret"), /may not read/);
  await assert.rejects(workspace.fs.readFile("docs-other/a"), /may not read/);
  await assert.rejects(workspace.fs.readFile("docs/a.md", { folder: "other" }), /No such workspace folder/);
  await assert.rejects(workspace.fs.readFile("docs"), /not a file/);
});

test("no path leads out of the workspace folder, even when all of it is readable", async () => {
  startHost({
    methods: ["window.showTextDocument"],
    files: [""]
  });
  const escapes = [
    "..",
    "../secret",
    "docs/../../secret",
    "docs/..",
    "./docs",
    "docs/.. /secret",
    "docs/.../secret",
    "/etc/passwd",
    "docs//a.md",
    "docs\\..\\..\\secret",
    "C:/Windows",
    "C:secret",
    "file:///etc/passwd",
    "\\\\server\\share",
    "docs/a.md::$DATA",
    "docs/a\0"
  ];
  for (const path of escapes) {
    await assert.rejects(workspace.fs.readFile(path), /does not accept/, path);
    await assert.rejects(workspace.fs.readDirectory(path), /does not accept/, path);
    await assert.rejects(pageWindow.showTextDocument(path), /does not accept/, path);
  }
  assert.deepEqual(read, []);
  assert.deepEqual(fakeEditor.calls, []);
});

test("a link is not followed, and a large file is not sent", async () => {
  await assert.rejects(workspace.fs.readFile("docs/link/secret"), /symbolic link/);
  await assert.rejects(workspace.fs.readDirectory("docs/link"), /symbolic link/);
  await assert.rejects(pageWindow.showTextDocument("docs/link/secret"), /symbolic link/);
  await assert.rejects(workspace.fs.readFile("docs/big"), /larger than/);
  assert.deepEqual(read, []);
});

test("the active editor is a snapshot, and only readable files open", async () => {
  assert.equal(await pageWindow.activeTextEditor(), undefined);
  Object.assign(fakeWindow, { activeTextEditor: EDITOR });
  const editor = await pageWindow.activeTextEditor();
  assert.equal(editor?.selectedText, "picked");
  assert.equal(editor?.uri, "file:///root/docs/a.md");
  await pageWindow.showTextDocument("docs/a.md", { selection: EDITOR.selection });
  await assert.rejects(pageWindow.showTextDocument("secret"), /may not read/);
  assert.equal(fakeEditor.calls.length, 1);
});

test("subscriptions hear events until disposed", async () => {
  const heard: unknown[] = [];
  const subscriptions = [
    workspace.onDidChangeConfiguration(["editor.fontSize", "files.eol"], change => heard.push(change)),
    pageWindow.onDidChangeActiveTextEditor(editor => heard.push(editor?.selectedText)),
    pageWindow.onDidChangeActiveColorTheme(theme => heard.push(theme))
  ];
  await Promise.all(subscriptions.map(subscription => subscription.ready));
  configurationChanged.fire({ affectsConfiguration: (setting: string) => setting === "files.eol" });
  configurationChanged.fire({ affectsConfiguration: () => false });
  editorChanged.fire(EDITOR);
  editorChanged.fire(undefined);
  themeChanged.fire({ kind: 2 });
  await setImmediate();
  assert.deepEqual(heard, [{ affected: ["files.eol"] }, "picked", undefined, { kind: 2 }]);
  for (const subscription of subscriptions) {
    subscription.dispose();
  }
  assert.equal(listenerCount(), 0);
});

test("disposing the bridge, or a message of a new page load, ends the listeners", async () => {
  const bridge = startHost();
  const first = pageWindow.onDidChangeActiveColorTheme(() => undefined);
  await first.ready;
  bridge.receive({
    vscodeSvelteWindow: {
      kind: "unsubscribe",
      session: "another load",
      id: 0
    }
  });
  assert.equal(listenerCount(), 0);
  const second = pageWindow.onDidChangeActiveColorTheme(() => undefined);
  await second.ready;
  bridge.dispose();
  assert.equal(listenerCount(), 0);
  first.dispose();
  second.dispose();
});

test("the new members are refused unless named, and writes need their own lists", async context => {
  context.mock.method(console, "warn", () => undefined);
  startHost({
    files: ["docs"],
    configuration: ["editor"]
  });
  await assert.rejects(env.language(), /may not call env.language/);
  await assert.rejects(env.uiKind(), /may not call/);
  await assert.rejects(pageWindow.activeColorTheme(), /may not call/);
  await assert.rejects(pageWindow.showWorkspaceFolderPick(), /may not call/);
  await assert.rejects(workspace.fs.stat("secret"), /may not read/);
  await assert.rejects(workspace.fs.writeFile("docs/a.md", "x"), /may not write "docs\/a.md"/);
  await assert.rejects(workspace.getConfiguration("editor").update("fontSize", 1), /may not write the setting/);
  await assert.rejects(workspace.createFileSystemWatcher("other", () => undefined).ready, /may not read "other"/);
  assert.equal(written.size, 0);
});

test("the environment, the theme and a picked folder are answered without URIs", async () => {
  startHost({
    methods: ["env.language", "env.appName", "env.uiKind", "window.activeColorTheme", "window.showWorkspaceFolderPick"]
  });
  assert.equal(await env.language(), "en");
  assert.equal(await env.appName(), "Visual Studio Code");
  assert.equal(await env.uiKind(), 1);
  assert.deepEqual(await pageWindow.activeColorTheme(), { kind: 2 });
  assert.deepEqual(await pageWindow.showWorkspaceFolderPick(), {
    name: "root",
    index: 0
  });
});

test("covered files are stat, written and watched, and no further", async () => {
  startHost({
    files: ["docs"],
    writableFiles: ["docs"],
    configuration: ["editor"],
    writableConfiguration: ["editor.fontSize"]
  });
  assert.deepEqual(await workspace.fs.stat("docs/a.md"), {
    type: 1,
    size: 4,
    ctime: 1,
    mtime: 2
  });
  await workspace.fs.writeFile("docs/new.md", "new");
  // A missing folder is created, as by VS Code's own writeFile
  await workspace.fs.writeFile("docs/made/deep.md", "deep");
  await workspace.getConfiguration("editor").update("fontSize", 14);
  await assert.rejects(workspace.getConfiguration("editor").update("tabSize", 2), /may not write/);
  await assert.rejects(workspace.fs.writeFile("docs/link/x", "x"), /symbolic link/);
  await assert.rejects(workspace.fs.writeFile("docs", "x"), /not a file/);
  assert.deepEqual(Object.fromEntries(written), {
    "/root/docs/new.md": "new",
    "/root/docs/made/deep.md": "deep",
    "editor.fontSize": 14
  });
  const heard: unknown[] = [];
  const watching = workspace.createFileSystemWatcher("docs", change => heard.push(change));
  await watching.ready;
  fileCreated.fire({ path: "/root/docs/new.md" });
  fileCreated.fire({ path: "/root/docs-other/a" });
  fileCreated.fire({ path: "/root/secret" });
  await afterBurst();
  assert.deepEqual(heard, [
    {
      type: 2,
      path: "docs/new.md"
    }
  ]);
  watching.dispose();
  assert.equal(listenerCount(), 0);
});

test("folders, deletes, moves and copies need writable files at both ends and stay inside the workspace folder", async context => {
  context.mock.method(console, "warn", () => undefined);
  startHost({
    files: ["docs"],
    writableFiles: ["docs"]
  });
  await workspace.fs.createDirectory("docs/sub");
  await workspace.fs.delete("docs/a.md");
  await workspace.fs.delete("docs/sub", { recursive: true });
  await workspace.fs.rename("docs/a.md", "docs/b.md", { overwrite: true });
  await workspace.fs.copy("docs/a.md", "docs/c.md");
  assert.deepEqual(changes, [
    "mkdir /root/docs/sub",
    "delete /root/docs/a.md false true",
    "delete /root/docs/sub true true",
    "rename /root/docs/a.md /root/docs/b.md true",
    "copy /root/docs/a.md /root/docs/c.md false"
  ]);
  await assert.rejects(workspace.fs.createDirectory("other/sub"), /may not write/);
  await assert.rejects(workspace.fs.rename("docs/a.md", "other/a.md"), /may not write "other\/a.md"/);
  await assert.rejects(workspace.fs.copy("other/a.md", "docs/a.md"), /may not write "other\/a.md"/);
  await assert.rejects(workspace.fs.delete("docs/link/secret"), /symbolic link/);
  await assert.rejects(workspace.fs.delete(""), /cannot be deleted|may not write ""/);
  await assert.rejects(workspace.fs.rename("docs/a.md", "docs/link/x"), /symbolic link/);
  assert.equal(changes.length, 5);
});

test("the host fetches only for the origins it names", async context => {
  context.mock.method(console, "warn", () => undefined);
  startHost({ fetchOrigins: ["https://api.example.test"] });
  await assert.rejects(
    hostFetch({
      url: "https://other.example.test/x",
      method: "GET",
      headers: []
    }),
    /may not fetch from "https:\/\/other.example.test"/
  );
});
