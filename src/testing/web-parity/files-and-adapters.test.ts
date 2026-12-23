// File System Access pickers over the port, and the adapters between VS Code's types and the web's
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { createTokenSource, signalOfToken, tokenOfSignal } from "#web/parity/adapters/abort.ts";
import { toDisposable, withSymbolDispose } from "#web/parity/adapters/dispose.ts";
import { asEventTarget } from "#web/parity/adapters/event-target.ts";
import { createParityPickers } from "#web/parity/files/pickers.ts";
import { installParity, ParityApi } from "#web/parity/parity.ts";
import type { ParityScope } from "#web/parity/parity.ts";
import { ParityMember } from "#web/parity/port.ts";
import { ColorThemeKind } from "#webview/window/schema/names.ts";

import { createFakeMedia } from "./fake-media.ts";
import { createFakeFs, createFakePort } from "./fake-port.ts";

const encoder = new TextEncoder();
const isDetail = createGuard(z.object({ detail: z.number() }));
const isNavigatorLike = createGuard(z.object({ language: z.string() }));
const FOLDER = "file:///work";

describe("File System Access over workspace.fs", () => {
  function setup(answers: Parameters<typeof createFakePort>[0] = {}) {
    const files = new Map<string, Uint8Array | null>([
      [FOLDER, null],
      [`${FOLDER}/a.txt`, encoder.encode("alpha")],
      [`${FOLDER}/sub`, null],
      [`${FOLDER}/sub/b.txt`, encoder.encode("beta")]
    ]);
    const fake = createFakePort({
      ...createFakeFs(files),
      [ParityMember.WORKSPACE_FOLDERS]: () => [{ uri: FOLDER }],
      ...answers
    });
    return {
      files,
      ...fake,
      pickers: createParityPickers(fake.port)
    };
  }

  it("showOpenFilePicker returns file handles that read, and maps types to extension filters", async () => {
    const { pickers, calls } = setup({
      [ParityMember.SHOW_OPEN_DIALOG]: () => [`${FOLDER}/a.txt`]
    });
    const [handle, ...rest] = await pickers.showOpenFilePicker({
      types: [
        {
          description: "Text",
          accept: {
            "text/plain": [".txt", ".md"]
          }
        }
      ]
    });
    assert.equal(rest.length, 0);
    assert.equal(handle?.kind, "file");
    assert.equal(handle?.name, "a.txt");
    assert.equal(await (await handle?.getFile())?.text(), "alpha");
    assert.deepEqual(calls[0]?.args[0], {
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: {
        Text: ["txt", "md"]
      }
    });
  });

  it("rejects with AbortError when the user cancels, as every picker does", async () => {
    const { pickers } = setup({
      [ParityMember.SHOW_OPEN_DIALOG]: () => undefined,
      [ParityMember.SHOW_SAVE_DIALOG]: () => undefined
    });
    await assert.rejects(pickers.showOpenFilePicker(), { name: "AbortError" });
    await assert.rejects(pickers.showDirectoryPicker(), { name: "AbortError" });
    await assert.rejects(pickers.showSaveFilePicker(), { name: "AbortError" });
  });

  it("showSaveFilePicker writes on close, and suggestedName lands in the first workspace folder", async () => {
    const { pickers, files, calls } = setup({
      [ParityMember.SHOW_SAVE_DIALOG]: () => `${FOLDER}/new.txt`
    });
    const handle = await pickers.showSaveFilePicker({ suggestedName: "new file.txt" });
    assert.deepEqual(calls.at(-1)?.args[0], { defaultUri: `${FOLDER}/new%20file.txt` });
    const writable = await handle.createWritable();
    await writable.write("saved");
    assert.equal(files.has(`${FOLDER}/new.txt`) && files.get(`${FOLDER}/new.txt`) !== null, false);
    await writable.close();
    assert.equal(new TextDecoder().decode(files.get(`${FOLDER}/new.txt`) ?? undefined), "saved");
  });

  it("showDirectoryPicker walks, creates and removes through workspace.fs", async () => {
    const { pickers, files } = setup({
      [ParityMember.SHOW_OPEN_DIALOG]: () => [FOLDER]
    });
    const directory = await pickers.showDirectoryPicker();
    assert.equal(directory.kind, "directory");
    const names: string[] = [];
    for await (const [name, child] of directory.entries()) {
      names.push(`${name}:${child.kind}`);
    }

    assert.deepEqual(names.toSorted(), ["a.txt:file", "sub:directory"]);
    const sub = await directory.getDirectoryHandle("sub");
    assert.equal(await (await (await sub.getFileHandle("b.txt")).getFile()).text(), "beta");
    await assert.rejects(directory.getFileHandle("missing.txt"), { name: "NotFoundError" });
    const made = await directory.getFileHandle("made.txt", { create: true });
    assert.equal(made.name, "made.txt");
    assert.ok(files.has(`${FOLDER}/made.txt`));
    await directory.removeEntry("made.txt");
    assert.equal(files.has(`${FOLDER}/made.txt`), false);
  });

  it("selects folders with the dialog's folder flag", async () => {
    const { pickers, calls } = setup({
      [ParityMember.SHOW_OPEN_DIALOG]: () => [FOLDER]
    });
    await pickers.showDirectoryPicker();
    assert.deepEqual(calls[0]?.args[0], {
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false
    });
  });
});

describe("AbortSignal and CancellationToken", () => {
  it("aborts the signal of a token when it is cancelled, once, and at once if already cancelled", () => {
    const source = createTokenSource();
    const signal = signalOfToken(source.token);
    assert.equal(signal.aborted, false);
    source.cancel();
    assert.equal(signal.aborted, true);
    assert.equal(signalOfToken(source.token).aborted, true);
  });

  it("makes a token of a signal: flag, listeners called once with undefined, disposal and thisArgs", () => {
    const controller = new AbortController();
    const token = tokenOfSignal(controller.signal);
    const seen: unknown[] = [];
    const context = { name: "ctx" };
    const disposables: { dispose(): unknown }[] = [];
    token.onCancellationRequested(
      function listener(this: unknown, value) {
        seen.push([this, value]);
      },
      context,
      disposables
    );
    const removed = token.onCancellationRequested(() => seen.push("removed"));
    removed.dispose();
    assert.equal(token.isCancellationRequested, false);
    assert.equal(disposables.length, 1);
    controller.abort();
    controller.abort();
    assert.equal(token.isCancellationRequested, true);
    assert.deepEqual(seen, [[context, undefined]]);
  });

  it("calls a listener added after cancellation asynchronously, as VS Code does", async () => {
    const controller = new AbortController();
    controller.abort();
    const token = tokenOfSignal(controller.signal);
    let isCalled = false;
    token.onCancellationRequested(() => {
      isCalled = true;
    });
    assert.equal(isCalled, false);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(isCalled, true);
  });

  it("does not call a listener disposed before the late call", async () => {
    const controller = new AbortController();
    controller.abort();
    let isCalled = false;
    tokenOfSignal(controller.signal)
      .onCancellationRequested(() => {
        isCalled = true;
      })
      .dispose();
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(isCalled, false);
  });
});

describe("EventTarget and Symbol.dispose", () => {
  it("turns an Event into an EventTarget with the value as detail, until disposed", () => {
    const listeners = new Set<(value: number) => unknown>();
    function event(listener: (value: number) => unknown) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    }

    const target = asEventTarget({
      event,
      type: "tick"
    });
    const seen: unknown[] = [];
    target.addEventListener("tick", (received: Event) => seen.push(isDetail(received) ? received.detail : undefined), {
      once: true
    });
    for (const listener of listeners) {
      listener(1);
      listener(2);
    }

    assert.deepEqual(seen, [1]);
    target[Symbol.dispose]();
    assert.equal(listeners.size, 0);
  });

  it("adds Symbol.dispose to the same object, keeping identity, and disposes once with toDisposable", () => {
    let count = 0;
    const original = {
      dispose() {
        count++;
      }
    };
    const disposable = withSymbolDispose(original);
    assert.equal(disposable, original);
    {
      using scope = disposable;
      assert.equal(scope, disposable);
    }

    assert.equal(count, 1);
    assert.equal(withSymbolDispose(original)[Symbol.dispose], disposable[Symbol.dispose]);
    let runs = 0;
    const once = toDisposable(() => runs++);
    once.dispose();
    once[Symbol.dispose]();
    assert.equal(runs, 1);
  });
});

describe("installParity", () => {
  function createScope() {
    const listeners = new Set<unknown>();
    const scope: ParityScope = {
      navigator: {},
      fetch: async () => new Response("native"),
      open: () => "native",
      location: {
        href: "vscode-webview://abc/"
      },
      document: {
        addEventListener: (_type, listener) => listeners.add(listener),
        removeEventListener: (_type, listener) => listeners.delete(listener)
      },
      matchMedia: createFakeMedia({ width: 100 }).matchMedia,
      dispatchEvent: () => true
    };
    return {
      scope,
      listeners
    };
  }

  it("installs nothing by default, and only what is asked", async () => {
    const { scope } = createScope();
    const fake = createFakePort();
    const before = Object.keys(scope);
    const uninstall = await installParity({
      scope,
      port: fake.port,
      apis: []
    });
    assert.deepEqual(Object.keys(scope), before);
    assert.equal(scope.navigator.clipboard, undefined);
    uninstall();

    const some = await installParity({
      scope,
      port: fake.port,
      apis: [ParityApi.PICKERS, ParityApi.CONFIRM]
    });
    assert.deepEqual(
      Object.getOwnPropertyNames(scope)
        .filter(key => !before.includes(String(key)))
        .toSorted(),
      ["confirmAsync", "showDirectoryPicker", "showOpenFilePicker", "showSaveFilePicker"]
    );
    some();
    assert.deepEqual(Object.keys(scope), before);
    assert.equal("showOpenFilePicker" in scope, false);
  });

  it("installs every API and undoes all of them", async () => {
    const { scope, listeners } = createScope();
    const { port, listenerCount } = createFakePort({
      [ParityMember.LANGUAGE]: () => "fr",
      [ParityMember.COLOR_THEME]: () => ({ kind: ColorThemeKind.Dark }),
      [ParityMember.WINDOW_STATE]: () => ({ focused: true })
    });
    const originals = [scope.open, scope.fetch, scope.matchMedia];
    const uninstall = await installParity({
      scope,
      port,
      apis: Object.values(ParityApi)
    });
    assert.equal(isNavigatorLike(scope.navigator) ? scope.navigator.language : "", "fr");
    assert.equal(listeners.size, 1);
    assert.equal(listenerCount(ParityMember.COLOR_THEME_CHANGED), 1);
    uninstall();
    assert.deepEqual([scope.open, scope.fetch, scope.matchMedia], originals);
    assert.equal(listeners.size, 0);
    assert.equal(listenerCount(ParityMember.COLOR_THEME_CHANGED), 0);
    assert.equal(listenerCount(ParityMember.WINDOW_STATE_CHANGED), 0);
  });

  it("undoes what it installed when a later API fails", async () => {
    const { scope } = createScope();
    const { port } = createFakePort();
    await assert.rejects(
      installParity({
        scope,
        port,
        apis: [ParityApi.CLIPBOARD, ParityApi.CONFIRM, ParityApi.LANGUAGE]
      })
    );
    assert.equal(scope.navigator.clipboard, undefined);
    assert.equal("confirmAsync" in scope, false);
  });
});
