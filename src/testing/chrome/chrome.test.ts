/// <reference types="chrome" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate as tick } from "node:timers/promises";

import { createChromeOn } from "#chrome/host/on.ts";
import { serveChromePage } from "#chrome/host/serve.ts";
import { createPageChrome } from "#chrome/page/create.ts";
import type { ChromeAllowance } from "#chrome/shared/protocol.ts";
import { createFake } from "#web/testing/fake-host.ts";

const I18N = {
  catalogs: {
    en: {
      greeting: {
        message: "Hello $NAME$",
        placeholders: {
          name: {
            content: "$1"
          }
        }
      }
    },
    he: {
      greeting: {
        message: "שלום $NAME$",
        placeholders: {
          name: {
            content: "$1"
          }
        }
      }
    }
  },
  defaultLocale: "en",
  getLocale: () => "he"
};

function hostChrome(id = `chrome-${Math.random()}`) {
  const fake = createFake();
  const { web, end } = fake.generation({ id });
  return {
    chrome: createChromeOn({
      web,
      i18n: I18N
    }),
    end
  };
}

/** A page and its host, joined as a webview joins them. */
function connect(allow: ChromeAllowance) {
  const { chrome, end } = hostChrome();
  const toHost = new Set<(message: unknown) => void>();
  const toPage: ((message: unknown) => void)[] = [];
  const served = serveChromePage({
    chrome,
    allow,
    webview: {
      async postMessage(message) {
        toPage[0]?.(structuredClone(message));
        return true;
      },
      onDidReceiveMessage(listener) {
        toHost.add(listener);
        return { dispose: () => toHost.delete(listener) };
      }
    }
  });
  const page = createPageChrome({
    link: {
      post(message) {
        for (const listener of toHost) {
          listener(structuredClone(message));
        }
      },
      onMessage: listener => toPage.push(listener)
    },
    options: {
      id: "ext",
      extensionUrl: "https://file+.vscode-resource/ext"
    }
  });
  return {
    chrome,
    page: page.chrome,
    disposePage: page.dispose,
    served,
    end,
    toHost
  };
}

describe("chrome.i18n", () => {
  it("answers in the IDE's language, with Chrome's fallbacks", async () => {
    const { chrome } = hostChrome();
    assert.equal(chrome.i18n.getMessage("greeting", "Avi"), "שלום Avi");
    assert.equal(chrome.i18n.getMessage("nobody"), "");
    assert.equal(chrome.i18n.getUILanguage(), "he");
    assert.deepEqual(await chrome.i18n.getAcceptLanguages(), ["he"]);
  });

  it("answers '' with no catalogs", () => {
    const fake = createFake();
    const { web } = fake.generation({ id: "plain" });
    assert.equal(
      createChromeOn({
        web,
        i18n: undefined
      }).i18n.getMessage("any"),
      ""
    );
  });
});

describe("host chrome types", () => {
  it("returns what @types/chrome names", async () => {
    const { chrome } = hostChrome();
    await chrome.alarms.create("a", { delayInMinutes: 5 });
    const alarm: Pick<chrome.alarms.Alarm, "name" | "scheduledTime" | "periodInMinutes"> | undefined =
      await chrome.alarms.get("a");
    const changes: chrome.storage.StorageChange = { newValue: 1 };
    assert.equal(alarm?.name, "a");
    assert.equal(changes.newValue, 1);
    await chrome.alarms.clearAll();
  });
});

describe("the page's chrome", () => {
  it("reads, writes and watches only the allowed keys", async () => {
    const { page, chrome, disposePage } = connect({ storageKeys: ["theme"] });
    const seen: unknown[] = [];
    page.storage.onChanged.addListener((changes, area) => seen.push([changes, area]));
    await page.storage.local.set({ theme: "dark" });
    assert.deepEqual(await page.storage.local.get("theme"), { theme: "dark" });
    assert.deepEqual(await page.storage.local.get(null), { theme: "dark" });
    await assert.rejects(page.storage.local.set({ secret: 1 }), /storage key "secret"/u);
    await assert.rejects(page.storage.local.get(["secret"]), /storage key/u);
    await chrome.storage.local.set({
      secret: 2,
      theme: "light"
    });
    await tick();
    assert.deepEqual(seen, [
      [
        {
          theme: {
            newValue: "dark"
          }
        },
        "local"
      ],
      [
        {
          theme: {
            oldValue: "dark",
            newValue: "light"
          }
        },
        "local"
      ]
    ]);
    await page.storage.local.clear();
    assert.deepEqual(await chrome.storage.local.get(["secret", "theme"]), { secret: 2 });
    disposePage();
  });

  it("sends messages to the host and the host to the page", async () => {
    const { page, chrome, served } = connect({});
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      respond({
        echo: message,
        from: sender.id
      });
      return true;
    });
    assert.deepEqual(await page.runtime.sendMessage({ n: 1 }), {
      echo: {
        n: 1
      },
      from: chrome.runtime.id
    });
    page.runtime.onMessage.addListener(async message => `page got ${String(message)}`);
    assert.equal(await served.sendMessage("hi"), "page got hi");
  });

  it("rejects when nobody listens", async () => {
    const { page } = connect({});
    await assert.rejects(page.runtime.sendMessage("x"), /Receiving end does not exist/u);
  });

  it("joins getURL to the extension's url", () => {
    const { page } = connect({});
    assert.equal(page.runtime.getURL("/a/b.png"), "https://file+.vscode-resource/ext/a/b.png");
  });

  it("refuses alarms unless allowed, and hears them when allowed", async () => {
    const { page: refused } = connect({});
    await assert.rejects(refused.alarms.getAll(), /use alarms/u);
    const { page, chrome } = connect({ alarms: true });
    await page.alarms.create("tick", { delayInMinutes: 10 });
    assert.equal((await page.alarms.get("tick"))?.name, "tick");
    assert.equal((await chrome.alarms.getAll()).length, 1);
    assert.equal(await page.alarms.clear("tick"), true);
    assert.deepEqual(await page.alarms.getAll(), []);
  });

  it("lists the contributed commands", async () => {
    const { page } = connect({});
    assert.deepEqual(await page.commands.getAll(), [
      {
        name: "a.run",
        description: "Run",
        shortcut: "ctrl+r"
      }
    ]);
  });

  it("ends listeners and waiting calls on dispose", async () => {
    const { page, disposePage, served, toHost } = connect({});
    const seen: unknown[] = [];
    page.storage.onChanged.addListener(change => seen.push(change));
    const waiting = served.sendMessage("never");
    served.dispose();
    await assert.rejects(waiting, /went away/u);
    assert.equal(toHost.size, 0);
    disposePage();
    page.storage.onChanged.addListener(change => seen.push(change));
    assert.equal(page.storage.onChanged.hasListeners(), false);
  });
});
