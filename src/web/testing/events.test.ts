import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { setImmediate as tick } from "node:timers/promises";

import { announceRealStop } from "#runtime/shared/suspension.ts";

import { createFake } from "./fake-host.ts";

describe("storage", () => {
  it("keeps JSON, tells one change per write and syncs the sync keys", async () => {
    const fake = createFake();
    const { web } = fake.generation({ id: "storage" });
    const seen: unknown[] = [];
    web.chrome.storage.onChanged.addListener((changes, area) => seen.push([changes, area]));
    await web.chrome.storage.local.set({ theme: "dark" });
    await web.chrome.storage.local.set({ theme: "dark" });
    await web.chrome.storage.session.set({ none: null });
    assert.deepEqual(await web.chrome.storage.session.get({ none: 1 }), { none: null });
    await web.chrome.storage.session.clear();
    seen.length -= 2;
    await web.chrome.storage.sync.set({ size: 2 });
    assert.deepEqual(
      await web.chrome.storage.local.get({
        theme: "light",
        other: 1
      }),
      {
        theme: "dark",
        other: 1
      }
    );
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
          size: {
            newValue: 2
          }
        },
        "sync"
      ]
    ]);
    assert.deepEqual(fake.synced.at(-1), ["chrome.storage.sync.size"]);
    await assert.rejects(web.chrome.storage.sync.set({ big: "x".repeat(9000) }), /QUOTA_BYTES_PER_ITEM/);
  });

  it("keeps session storage across a swap and drops the old listeners", async () => {
    const fake = createFake();
    const first = fake.generation({ id: "swap" });
    let oldCalls = 0;
    first.web.chrome.storage.onChanged.addListener(() => oldCalls++);
    await first.web.chrome.storage.session.set({ a: 1 });
    first.web.sessionStorage.setItem("b", "2");
    first.end();
    const { web } = fake.generation({ id: "swap" });
    await web.chrome.storage.session.set({ a: 3 });
    assert.equal(oldCalls, 1);
    assert.equal(web.sessionStorage.getItem("b"), "2");
    web.localStorage.setItem("n", String(5));
    assert.equal(web.localStorage.getItem("n"), "5");
    assert.equal(web.localStorage.length, 1);
  });
});

describe("alarms", () => {
  it("survive a swap and reach the new listener once, even when due in the gap", async () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const fake = createFake();
    const first = fake.generation({ id: "alarms" });
    const names: string[] = [];
    first.web.chrome.alarms.onAlarm.addListener(() => names.push("old"));
    await first.web.chrome.alarms.create("soon", { delayInMinutes: 0.1 });
    await assert.rejects(
      first.web.chrome.alarms.create("bad", {
        when: 1,
        delayInMinutes: 1
      }),
      TypeError
    );
    first.end();
    mock.timers.tick(30_000);
    const second = fake.generation({ id: "alarms" });
    second.web.chrome.alarms.onAlarm.addListener(({ name }) => names.push(name));
    await tick();
    assert.deepEqual(names, ["soon"]);
    await second.web.chrome.alarms.create("again", { periodInMinutes: 1 });
    second.end();
    const third = fake.generation({ id: "alarms" });
    third.web.chrome.alarms.onAlarm.addListener(({ name }) => names.push(`third:${name}`));
    mock.timers.tick(60_000);
    assert.deepEqual(names, ["soon", "third:again"]);
    assert.equal(await third.web.chrome.alarms.clear("again"), true);
    mock.timers.reset();
  });
});

describe("notifications, runtime and shell", () => {
  it("hands a button pressed after a swap to the new generation", async () => {
    const fake = createFake();
    const first = fake.generation({ id: "toast" });
    await first.web.chrome.notifications.create("n", {
      type: "basic",
      title: "T",
      message: "M",
      buttons: [{ title: "Go" }]
    });
    first.end();
    const { web } = fake.generation({ id: "toast" });
    const pressed: unknown[] = [];
    web.chrome.notifications.onButtonClicked.addListener((id, button) => pressed.push([id, button]));
    fake.messages[0]?.answer("Go");
    await tick();
    assert.deepEqual(pressed, [["n", 0]]);
  });

  it("fires the web Notification's show and close", async () => {
    const fake = createFake();
    const { web } = fake.generation({ id: "web-notification" });
    const events: string[] = [];
    const shown = new web.Notification("Hi", { body: "there" });
    shown.onshow = () => events.push("show");
    shown.addEventListener("close", () => events.push("close"));
    await tick();
    fake.messages[0]?.answer();
    await tick();
    assert.deepEqual(events, ["show", "close"]);
  });

  it("installs once, messages between entrypoints and suspends", async () => {
    const fake = createFake();
    const one = fake.generation({ id: "runtime" });
    const reasons: string[] = [];
    one.web.chrome.runtime.onInstalled.addListener(({ reason }) => reasons.push(reason));
    await tick();
    const two = fake.generation({ id: "runtime" });
    two.web.chrome.runtime.onInstalled.addListener(({ reason }) => reasons.push(reason));
    await tick();
    assert.deepEqual(reasons, ["install"]);
    await assert.rejects(one.web.chrome.runtime.sendMessage("ping"), /Receiving end does not exist/);
    two.web.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => sendResponse(`${message}:pong`));
    assert.equal(await one.web.chrome.runtime.sendMessage("ping"), "ping:pong");
    let isSuspended = false;
    two.web.chrome.runtime.onSuspend.addListener(() => (isSuspended = true));
    // A hot swap ends a generation without suspending; only the real stop does
    two.end();
    assert.equal(isSuspended, false);
    const three = fake.generation({ id: "runtime" });
    three.web.chrome.runtime.onSuspend.addListener(() => (isSuspended = true));
    await announceRealStop();
    assert.ok(isSuspended);
    three.end();
  });

  it("registers commands once per generation and leaves no VS Code listener behind", async () => {
    const fake = createFake();
    const options = {
      commands: ["a.run"],
      action: {
        icon: "inbox"
      }
    };
    for (let i = 0; i < 2; i++) {
      const { web, end } = fake.generation({
        id: "shell",
        options
      });
      web.chrome.commands.onCommand.addListener(() => undefined);
      web.chrome.windows.onFocusChanged.addListener(() => undefined);
      web.chrome.tabs.onCreated.addListener(() => undefined);
      assert.deepEqual([...fake.commands.keys()].sort(), ["a.run", "shell.chromeAction"]);
      assert.deepEqual((await web.chrome.commands.getAll())[0], {
        name: "a.run",
        description: "Run",
        shortcut: "ctrl+r"
      });
      end();
      assert.equal(fake.commands.size + fake.tabListeners.size + fake.stateListeners.size, 0);
    }
  });

  it("refuses what has no honest target", async () => {
    const { web } = createFake().generation({ id: "refusals" });
    await assert.rejects(web.chrome.tabs.create({ url: "https://example.com" }), /cannot open/);
    await assert.rejects(web.chrome.identity.getAuthToken(), /identity/);
    await assert.rejects(web.chrome.sidePanel.open(), /sidePanel/);
    assert.throws(() => web.open("command:workbench.action.reloadWindow"), { name: "SecurityError" });
    assert.equal(web.open("https://example.com/"), null);
  });
});

describe("web standards in place of chrome.*", () => {
  it("answers IdleDetector and the Badging API, and has no chrome.idle", async () => {
    const fake = createFake();
    const { web, end } = fake.generation({ id: "standards" });
    assert.equal("idle" in web.chrome, false);
    const detector = new web.IdleDetector();
    await detector.start();
    assert.equal(detector.screenState, null);
    assert.notEqual(detector.userState, null);
    await assert.rejects(detector.start(), { name: "InvalidStateError" });
    assert.equal(fake.stateListeners.size, 1);
    await web.navigator.setAppBadge(3);
    assert.equal(await web.chrome.action.getBadgeText(), "3");
    await web.navigator.clearAppBadge();
    assert.equal(await web.chrome.action.getBadgeText(), "");
    await assert.rejects(web.navigator.setAppBadge(-1), TypeError);
    end();
    assert.equal(fake.stateListeners.size, 0);
  });
});
