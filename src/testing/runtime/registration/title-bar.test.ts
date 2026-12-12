import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import { Menu } from "#entrypoint/declared/menus.ts";
import { manifestIcon, titleBarDeclarations, titleBarDeclarationsOf } from "#entrypoint/title-bar/declare.ts";
import { defineTitleBarAction, StatusBarSide, TitleBarPlace } from "#entrypoint/title-bar/title-bar.ts";
import type { TitleBarActionController, TitleBarActionEvent } from "#entrypoint/title-bar/title-bar.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";
import type * as names from "#runtime/entrypoints/title-bar/names.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");
const { bothWhen, initialStateOf, stateWhen }: typeof names = load("#runtime/entrypoints/title-bar/names.ts");

const STATES = [
  {
    id: "off",
    title: "Wrap",
    icon: "$(word-wrap)",
    text: "Wrap"
  },
  {
    id: "on",
    title: "Unwrap",
    icon: {
      png: "media/on.png"
    }
  }
];

/** VS Code's side as far as a title bar action reaches: commands, context keys, the status bar and a memento. */
function fakeHost() {
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const contexts: [string, unknown][] = [];
  const stored = new Map<string, unknown>();
  const items: Record<string, unknown>[] = [];
  const vscode = {
    StatusBarAlignment: {
      Left: 1,
      Right: 2
    },
    commands: {
      registerCommand(id: string, callback: (...args: unknown[]) => unknown) {
        assert.ok(!commands.has(id), `command '${id}' already exists`);
        commands.set(id, callback);
        return { dispose: () => commands.delete(id) };
      },
      executeCommand(id: string, ...args: unknown[]) {
        if (id === "setContext") {
          contexts.push([String(args[0]), args[1]]);
          return Promise.resolve();
        }

        return Promise.resolve(commands.get(id)?.(...args));
      }
    },
    window: {
      createStatusBarItem(id: string, alignment: number, priority: number | undefined) {
        const item: Record<string, unknown> = {
          id,
          alignment,
          priority,
          isShown: false
        };
        Object.assign(item, {
          show: () => Object.assign(item, { isShown: true }),
          dispose: () => Object.assign(item, { isDisposed: true })
        });
        items.push(item);
        return item;
      }
    }
  };
  const context = {
    subscriptions: [],
    workspaceState: {
      get: (key: string) => stored.get(key),
      update: (key: string, value: unknown) => Promise.resolve(stored.set(key, value)).then(() => {})
    }
  };
  return {
    vscode,
    context,
    commands,
    contexts,
    stored,
    items
  };
}

function wrapAction(run: (event: TitleBarActionEvent) => unknown) {
  return defineTitleBarAction({
    command: "lab.wrap",
    title: "Toggle Wrap",
    states: STATES,
    places: [
      {
        place: TitleBarPlace.EDITOR_TITLE,
        order: 1
      },
      {
        place: TitleBarPlace.VIEW_TITLE,
        viewId: "lab.view",
        when: "a || b"
      },
      {
        place: TitleBarPlace.STATUS_BAR,
        side: StatusBarSide.RIGHT,
        priority: 5
      }
    ],
    run
  });
}

function registered(parts: { host: ReturnType<typeof fakeHost>; definition: ReturnType<typeof wrapAction> }) {
  return register(
    Object({
      vscode: parts.host.vscode,
      context: parts.host.context,
      definition: parts.definition
    })
  );
}

describe("title bar action names", () => {
  it("starts in the named state, else the first", () => {
    assert.equal(
      initialStateOf({
        states: STATES,
        initialState: "on"
      }),
      "on"
    );
    assert.equal(
      initialStateOf({
        states: STATES,
        initialState: "gone"
      }),
      "off"
    );
  });

  it("shows the initial state until the key names another, and one state always", () => {
    const action = {
      command: "x",
      states: STATES,
      initialState: undefined
    };
    assert.equal(
      stateWhen({
        action,
        stateId: "off"
      }),
      "x.state != on"
    );
    assert.equal(
      stateWhen({
        action,
        stateId: "on"
      }),
      "x.state == on"
    );
    assert.equal(
      stateWhen({
        action: {
          ...action,
          states: STATES.slice(0, 1)
        },
        stateId: "off"
      }),
      undefined
    );
  });

  it("keeps an `||` of either side whole", () => {
    assert.equal(
      bothWhen({
        first: "a",
        second: "b || c"
      }),
      "a && (b || c)"
    );
    assert.equal(
      bothWhen({
        first: undefined,
        second: "b"
      }),
      "b"
    );
  });
});

describe("title bar action declarations", () => {
  it("declares the palette command and one hidden command per state, placed by state", () => {
    const [own, off, on] = titleBarDeclarations(wrapAction(() => {}));
    assert.deepEqual(own, {
      kind: "command",
      command: "lab.wrap",
      title: "Toggle Wrap"
    });
    assert.equal(off?.icon, "$(word-wrap)");
    assert.equal(on?.icon, "media/on.png");
    assert.deepEqual(on?.menus, {
      [Menu.COMMAND_PALETTE]: {
        when: "false"
      },
      [Menu.EDITOR_TITLE]: [
        {
          group: "navigation@1",
          when: "lab.wrap.state == on"
        }
      ],
      [Menu.VIEW_TITLE]: [
        {
          group: "navigation",
          when: "view == lab.view && lab.wrap.state == on && (a || b)"
        }
      ]
    });
  });

  it("takes codicons and files, and names the command an inline image cannot show in", () => {
    assert.equal(
      manifestIcon({
        icon: {
          codicon: "bug"
        },
        command: "x"
      }),
      "$(bug)"
    );
    assert.throws(
      () =>
        manifestIcon({
          icon: {
            text: "A"
          },
          command: "x.a"
        }),
      /x\.a/u
    );
  });

  it("leaves other kinds alone and refuses a malformed action", () => {
    assert.equal(
      titleBarDeclarationsOf({
        kind: "command",
        command: "x"
      }),
      undefined
    );
    assert.throws(
      () =>
        titleBarDeclarationsOf({
          kind: "titleBarAction",
          command: "x",
          states: []
        }),
      /x/u
    );
  });
});

describe("title bar action registration", () => {
  it("runs every state's command with the state, and shows a new state everywhere", async () => {
    const host = fakeHost();
    const seen: string[] = [];
    const registration = registered({
      host,
      definition: wrapAction(async ({ state, setState }) => {
        seen.push(state);
        await setState(state === "on" ? "off" : "on");
      })
    });
    await host.vscode.commands.executeCommand("lab.wrap.off");
    await host.vscode.commands.executeCommand("lab.wrap");
    assert.deepEqual(seen, ["off", "on"]);
    assert.deepEqual(host.contexts.at(-1), ["lab.wrap.state", "off"]);
    assert.equal(host.stored.get("lab.wrap.state"), "off");
    const [item] = host.items;
    assert.equal(item?.["text"], "$(word-wrap) Wrap");
    assert.equal(item?.["alignment"], host.vscode.StatusBarAlignment.Right);
    registration.dispose();
    assert.equal(item?.["isDisposed"], true);
    assert.equal(host.commands.size, 0);
  });

  it("picks the stored state up again after a swap, and ends on the last state asked", async () => {
    const host = fakeHost();
    host.stored.set("lab.wrap.state", "on");
    let controller: TitleBarActionController | undefined;
    const definition = {
      ...wrapAction(() => {}),
      onAction: (given: TitleBarActionController) => (controller = given)
    };
    registered({
      host,
      definition
    });
    assert.equal(controller?.state, "on");
    await Promise.all([controller?.setState("off"), controller?.setState("on")]);
    assert.deepEqual(host.contexts.at(-1), ["lab.wrap.state", "on"]);
    await assert.rejects(controller?.setState("gone") ?? Promise.resolve(), RangeError);
  });

  it("changes nothing once disposed", async () => {
    const host = fakeHost();
    let controller: TitleBarActionController | undefined;
    const definition = {
      ...wrapAction(() => {}),
      onAction: (given: TitleBarActionController) => (controller = given)
    };
    registered({
      host,
      definition
    }).dispose();
    const before = host.contexts.length;
    await controller?.setState("on");
    assert.equal(host.contexts.length, before);
  });
});
