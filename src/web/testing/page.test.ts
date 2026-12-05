import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate as tick } from "node:timers/promises";

import type { WebAllowance } from "#web/page/bridge.ts";
import { createPageApis } from "#web/page/client.ts";

import { createFake } from "./fake-host.ts";

/** A page and its host, joined as a webview joins them. */
function connect(allow: WebAllowance) {
  const fake = createFake();
  const { web, end } = fake.generation({ id: `page-${Math.random()}` });
  const toHost = new Set<(message: unknown) => void>();
  const toPage: ((message: unknown) => void)[] = [];
  web.serveWebview({
    webview: {
      async postMessage(message) {
        toPage[0]?.(structuredClone(message));
        return true;
      },
      onDidReceiveMessage(listener) {
        toHost.add(listener);
        return { dispose: () => toHost.delete(listener) };
      }
    },
    allow
  });
  const page = createPageApis({
    post(message) {
      for (const listener of toHost) {
        listener(structuredClone(message));
      }
    },
    onMessage(listener) {
      toPage.push(listener);
    }
  });
  return {
    fake,
    web,
    page,
    end,
    toHost
  };
}

describe("the page bridge", () => {
  it("refuses everything by default", async () => {
    const { page } = connect({});
    const denied = { name: "NotAllowedError" };
    await assert.rejects(page.chrome.storage.local.get("a"), denied);
    await assert.rejects(page.chrome.storage.local.set({ a: 1 }), denied);
    await assert.rejects(page.chrome.downloads.download({ url: "https://example.com/a" }), denied);
    await assert.rejects(page.showOpenFilePicker(), denied);
    await assert.rejects(page.showSaveFilePicker(), denied);
  });

  it("shows only the allowed keys", async () => {
    const { web, page, end, toHost } = connect({ storageKeys: ["theme"] });
    const seen: unknown[] = [];
    page.chrome.storage.onChanged.addListener(changes => seen.push(changes));
    await web.chrome.storage.local.set({
      theme: "dark",
      secret: "s"
    });
    assert.deepEqual(await page.chrome.storage.local.get("theme"), { theme: "dark" });
    await assert.rejects(page.chrome.storage.local.get(["theme", "secret"]), /secret/);
    assert.deepEqual(seen, [
      {
        theme: {
          newValue: "dark"
        }
      }
    ]);
    end();
    assert.equal(toHost.size, 0);
  });

  it("writes only the file the user chose, and reads what they opened", async () => {
    const { fake, page } = connect({
      openFilePicker: true,
      saveFilePicker: true
    });
    await assert.rejects(page.showSaveFilePicker(), { name: "AbortError" });
    fake.answers.save = "file:///out.txt";
    const handle = await page.showSaveFilePicker({ suggestedName: "out.txt" });
    const writable = await handle.createWritable();
    await writable.write("hello");
    await writable.close();
    assert.equal(new TextDecoder().decode(fake.files.get("file:///out.txt") ?? undefined), "hello");
    fake.answers.open = ["file:///out.txt"];
    const [opened] = await page.showOpenFilePicker();
    assert.equal(await (await opened?.getFile())?.text(), "hello");
  });

  it("relays a notification's events", async () => {
    const { fake, page } = connect({ notifications: true });
    const events: string[] = [];
    const shown = new page.Notification("Hi");
    shown.onclose = () => events.push("close");
    await tick();
    fake.messages[0]?.answer();
    await tick();
    assert.deepEqual(events, ["close"]);
  });
});

describe("file handles", () => {
  it("keeps a private file system and refuses names with separators", async () => {
    const { web } = createFake().generation({ id: "opfs" });
    const directory = await web.navigator.storage.getDirectory();
    const file = await directory.getFileHandle("a.txt", { create: true });
    const writable = await file.createWritable();
    await writable.write("abc");
    await writable.write({
      type: "write",
      position: 1,
      data: "Z"
    });
    await writable.close();
    assert.equal(await (await file.getFile()).text(), "aZc");
    await assert.rejects(directory.getFileHandle("../x"), TypeError);
    await assert.rejects(directory.getFileHandle("none"), { name: "NotFoundError" });
    assert.deepEqual(await Array.fromAsync(directory.keys()), ["a.txt"]);
  });
});
