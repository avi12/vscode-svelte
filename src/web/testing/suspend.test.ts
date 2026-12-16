import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, describe, it, mock } from "node:test";

import type * as lifecycle from "#runtime/entrypoints/lifecycle.ts";
import { announceRealStop, onRealStop, SUSPEND_BUDGET_MS } from "#runtime/shared/suspension.ts";

import { createFake } from "./fake-host.ts";

describe("runtime.onSuspend", () => {
  afterEach(() => {
    mock.timers.reset();
  });

  it("runs when the extension really stops, and waits for a listener that returns a promise", async () => {
    const fake = createFake();
    const generation = fake.generation({ id: "suspend-wait" });
    const { web } = generation;
    const seen: string[] = [];
    web.chrome.runtime.onSuspend.addListener(async () => {
      await Promise.resolve();
      seen.push("saved");
    });
    web.chrome.runtime.onSuspend.addListener(() => {
      throw new Error("one listener failing");
    });
    await announceRealStop();
    assert.deepEqual(seen, ["saved"]);
    generation.end();
  });

  it("does not run when a hot swap replaces the generation", async () => {
    const fake = createFake();
    const first = fake.generation({ id: "suspend-swap" });
    let calls = 0;
    first.web.chrome.runtime.onSuspend.addListener(() => calls++);
    first.end();
    fake.generation({ id: "suspend-swap" });
    await announceRealStop();
    assert.equal(calls, 0);
  });

  it("stops waiting after the budget", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const fake = createFake();
    const generation = fake.generation({ id: "suspend-cap" });
    const { web } = generation;
    web.chrome.runtime.onSuspend.addListener(() => new Promise<void>(() => undefined));
    let isDone = false;
    const announcing = announceRealStop().then(() => {
      isDone = true;
    });
    mock.timers.tick(SUSPEND_BUDGET_MS - 1);
    await Promise.resolve();
    assert.equal(isDone, false);
    mock.timers.tick(1);
    await announcing;
    assert.equal(isDone, true);
    generation.end();
  });
});

describe("the extension's deactivate", () => {
  it("announces the stop before the entrypoints deactivate", async () => {
    const load = createRequire(import.meta.url);
    const { createExtension }: typeof lifecycle = load("#runtime/entrypoints/lifecycle.ts");
    const order: string[] = [];
    const forget = onRealStop(async () => {
      await Promise.resolve();
      order.push("suspend");
    });
    const extension = createExtension({
      vscode: Object.assign(JSON.parse("{}"), {
        extensions: {
          getExtension: () => undefined
        },
        commands: {
          executeCommand: async () => undefined
        }
      }),
      entrypoints: [
        {
          name: "main",
          load: async () => ({
            default: {
              kind: "extension",
              activate: () => undefined,
              deactivate: () => order.push("deactivate")
            }
          })
        }
      ]
    });
    await extension.activate(Object.assign(JSON.parse("{}"), { subscriptions: [] }));
    await extension.deactivate();
    forget();
    assert.deepEqual(order, ["suspend", "deactivate"]);
  });
});
