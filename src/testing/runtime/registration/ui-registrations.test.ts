import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import type * as lifecycle from "#runtime/entrypoints/lifecycle.cjs";

const load = createRequire(import.meta.url);
const { activateEntrypoint, definitionOf }: typeof lifecycle = load("#runtime/entrypoints/lifecycle.cjs");

type Callback = (...args: unknown[]) => unknown;

/** A `vscode` whose commands can be run and whose boxes and terminals record what happens to them. */
function fakeVscode() {
  const events: string[] = [];
  const commands = new Map<string, Callback>();
  const hide: Callback[] = [];
  const terminals: { exitStatus: object | undefined }[] = [];
  function box() {
    return {
      onDidHide: (listener: Callback) => hide.push(listener),
      show: () => events.push("show"),
      dispose: () => events.push("dispose")
    };
  }
  const vscode = JSON.parse("{}");
  vscode.commands = {
    registerCommand(id: string, callback: Callback) {
      commands.set(id, callback);
      return { dispose: () => commands.delete(id) };
    }
  };
  vscode.window = {
    createQuickPick: box,
    createInputBox: box,
    createTerminal() {
      events.push("create");
      const terminal: (typeof terminals)[number] & Record<string, unknown> = {
        exitStatus: undefined,
        show: () => events.push("show"),
        dispose: () => events.push("dispose")
      };
      terminals.push(terminal);
      return terminal;
    }
  };
  return {
    vscode,
    events,
    commands,
    hide,
    terminals
  };
}

interface Activation {
  vscode: ReturnType<typeof fakeVscode>["vscode"];
  definition: object;
}

async function activate({ vscode, definition }: Activation) {
  const subscriptions: { dispose(): unknown }[] = [];
  const context = JSON.parse("{}");
  context.subscriptions = subscriptions;
  await activateEntrypoint({
    vscode,
    definition: definitionOf({
      name: "ui",
      exported: {
        default: definition
      }
    }),
    context
  });
  return subscriptions;
}

describe("UI entrypoints", () => {
  for (const [kind, onBox] of [
    ["quickPick", "onQuickPick"],
    ["inputBox", "onInputBox"]
  ] as const) {
    it(`opens a ${kind} only on its command, set up before it shows, and disposes it once hidden`, async () => {
      const { vscode, events, commands, hide } = fakeVscode();
      await activate({
        vscode,
        definition: {
          kind,
          command: "a.open",
          [onBox]: (_box: unknown, _context: unknown, argument: string) => events.push(argument)
        }
      });
      assert.deepEqual(events, []);
      commands.get("a.open")?.("set up");
      hide[0]?.();
      assert.deepEqual(events, ["set up", "show", "dispose"]);
    });
  }

  it("closes an open box when its entrypoint is disposed, and one that fails to set up", async () => {
    const { vscode, events, commands } = fakeVscode();
    const subscriptions = await activate({
      vscode,
      definition: {
        kind: "quickPick",
        command: "a.open",
        onQuickPick(_box: unknown, _context: unknown, isFailing: boolean) {
          if (isFailing) {
            throw new Error("no items");
          }
        }
      }
    });
    assert.throws(() => commands.get("a.open")?.(true), /no items/u);
    commands.get("a.open")?.(false);
    subscriptions[0]?.dispose();
    assert.deepEqual(events, ["dispose", "show", "dispose"]);
    assert.equal(commands.size, 0);
  });

  it("reuses a terminal until it is closed", async () => {
    const { vscode, events, commands, terminals } = fakeVscode();
    const subscriptions = await activate({
      vscode,
      definition: {
        kind: "terminal",
        command: "a.shell"
      }
    });
    assert.deepEqual(events, []);
    commands.get("a.shell")?.();
    commands.get("a.shell")?.();
    const [first] = terminals;
    assert.ok(first);
    first.exitStatus = {};
    commands.get("a.shell")?.();
    subscriptions[0]?.dispose();
    assert.deepEqual(events, ["create", "show", "show", "create", "show", "dispose"]);
  });

  it("subscribes an event listener on activation", async () => {
    const heard: unknown[] = [];
    const listeners: Callback[] = [];
    const subscriptions = await activate({
      vscode: JSON.parse("{}"),
      definition: {
        kind: "eventListener",
        getEvent: () => (listener: Callback) => {
          listeners.push(listener);
          return { dispose() {} };
        },
        listener: (value: unknown) => heard.push(value)
      }
    });
    listeners[0]?.("saved");
    assert.deepEqual(heard, ["saved"]);
    assert.equal(subscriptions.length, 1);
  });
});
