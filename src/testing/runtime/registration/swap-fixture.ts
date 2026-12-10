import { createRequire } from "node:module";
import { setImmediate as nextTurn } from "node:timers/promises";

import type * as generationsModule from "#runtime/host/generations.ts";
import { createLiveApi } from "#runtime/live-api.ts";
// A VS Code whose UI the swap tests can look at, with the real live API and generations over it
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const load = createRequire(import.meta.url);
const { createGenerations }: typeof generationsModule = load("#runtime/host/generations.ts");

const SCOPE = "background";

type Listener = (value?: unknown) => unknown;

/** One of VS Code's events, which the test fires. */
function fakeEvent() {
  const listeners = new Set<Listener>();
  /** Takes VS Code's own parameters: the listener, its `this` and where to put the subscription. */
  function event(...[listener, , subscriptions]: [Listener, unknown?, { dispose(): unknown }[]?]) {
    listeners.add(listener);
    const subscription = {
      dispose: () => listeners.delete(listener)
    };
    subscriptions?.push(subscription);
    return subscription;
  }
  return {
    event,
    fire(value?: unknown) {
      for (const listener of listeners) {
        listener(value);
      }
    }
  };
}

interface Row {
  label: string;
}

/** VS Code shows one quick input at a time, so showing one hides the one before. */
function fakeBox(visible: Set<() => void>) {
  const hidden = fakeEvent();
  const accepted = fakeEvent();
  function hide() {
    visible.delete(hide);
    hidden.fire();
  }
  const items: Row[] = [];
  const activeItems: Row[] = [];
  const selectedItems: Row[] = [];
  return {
    value: "",
    title: "",
    items,
    activeItems,
    selectedItems,
    canSelectMany: false,
    isShown: false,
    isDisposed: false,
    onDidHide: hidden.event,
    onDidAccept: accepted.event,
    accept: accepted.fire,
    hide,
    show() {
      for (const hideOther of visible) {
        if (hideOther !== hide) {
          hideOther();
        }
      }

      visible.add(hide);
      this.isShown = true;
    },
    dispose() {
      this.isDisposed = true;
    }
  };
}

/** Anything created and disposed, which the tests count. */
function fakeResource<Extra extends object>(extra: Extra) {
  return {
    ...extra,
    isDisposed: false,
    dispose() {
      this.isDisposed = true;
    }
  };
}

/** The generations of one entrypoint, and what VS Code holds for them. */
export function setUpSwaps() {
  const fake = createFakeVscode();
  const commands = new Map<string, Listener>();
  const boxes: ReturnType<typeof fakeBox>[] = [];
  const visible = new Set<() => void>();
  const barItems: Record<string, unknown>[] = [];
  const statusItems: Record<string, unknown>[] = [];
  const saved = fakeEvent();
  const watched = fakeEvent();
  const rendered = fakeEvent();
  const terminals: { isDisposed: boolean }[] = [];
  const loggers: { isDisposed: boolean }[] = [];
  const watchers: { isDisposed: boolean }[] = [];

  /** VS Code's own parameters: the command and its callback. */
  function registerCommand(...[id, callback]: [string, Listener]) {
    commands.set(id, callback);
    return { dispose: () => commands.delete(id) };
  }
  function box() {
    const opened = fakeBox(visible);
    boxes.push(opened);
    return opened;
  }

  const module = {
    ...fake.module,
    commands: {
      registerCommand,
      registerTextEditorCommand: registerCommand
    },
    window: {
      ...fake.module.window,
      createTerminal() {
        const terminal = fakeResource({
          exitStatus: undefined,
          show() {}
        });
        terminals.push(terminal);
        return terminal;
      },
      createStatusBarItem(id: string) {
        const item = fakeResource<Record<string, unknown>>({
          id,
          isShown: false,
          show() {
            item["isShown"] = true;
          },
          hide() {
            item["isShown"] = false;
          }
        });
        barItems.push(item);
        return item;
      },
      createQuickPick: box,
      createInputBox: box
    },
    languages: {
      ...fake.module.languages,
      createLanguageStatusItem(id: string) {
        const item = fakeResource<Record<string, unknown>>({ id });
        statusItems.push(item);
        return item;
      }
    },
    workspace: {
      onDidSaveTextDocument: saved.event,
      createFileSystemWatcher() {
        const watcher = fakeResource({
          onDidCreate: watched.event,
          onDidChange: watched.event,
          onDidDelete: watched.event
        });
        watchers.push(watcher);
        return watcher;
      }
    },
    env: {
      createTelemetryLogger() {
        const logger = fakeResource({});
        loggers.push(logger);
        return logger;
      }
    },
    notebooks: {
      createRendererMessaging: () => ({
        onDidReceiveMessage: rendered.event
      })
    }
  };
  const live = createLiveApi({
    vscode: module,
    swapMessage: "liveSwap"
  });
  const context = JSON.parse("{}");
  context.subscriptions = [];
  const generations = createGenerations({
    context,
    live: fakeOf(live),
    log(message: string) {
      throw new Error(message);
    }
  });

  return {
    fake,
    vscode: live.api,
    commands,
    boxes,
    terminals,
    statusItems,
    barItems,
    saved,
    watched,
    rendered,
    loggers,
    watchers,
    /** What a save of the entrypoint's file does: its running version gives way to `definition`. */
    async swapTo(definition: object) {
      await generations.switchTo({
        entrypoint: {
          name: SCOPE,
          file: `${SCOPE}.ts`
        },
        exported: {
          default: definition
        }
      });
      await generations.adoptViews();
      await nextTurn();
    }
  };
}
