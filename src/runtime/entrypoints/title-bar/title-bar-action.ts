// Registers a title bar action: the command of each state, the context key their menu entries show by, and a status
// bar item when the action is placed there. The state is kept in the workspace state, so a hot swap or a reload finds
// it again; disposing removes every command and the item, and the next version registers them anew
import type * as vscodeTypes from "vscode";
import type { ExtensionContext, StatusBarItem } from "vscode";

import type { Register } from "#runtime/entrypoints/registrations.ts";
import { iconText } from "#runtime/shared/icons/icon.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

import { isTitleBarActionData, StatusBarSide, TitleBarPlace } from "./model.ts";
import type { TitleBarActionData, TitleBarPlacement, TitleBarState } from "./model.ts";
import { initialStateOf, stateCommand, stateContextKey } from "./names.ts";

const isStateId = lazyGuard(z => z.string());
type StatusPlacement = Extract<TitleBarPlacement, { place: typeof TitleBarPlace.STATUS_BAR }>;

/** What the status bar shows for a state: its icon as a codicon or text, then its text, else its title. */
export function statusText(state: TitleBarState) {
  const text = [state.icon === undefined ? "" : iconText(state.icon), state.text ?? ""].filter(Boolean).join(" ");
  return text === "" ? state.title : text;
}

function createItem({
  vscode,
  action,
  placement
}: {
  vscode: typeof vscodeTypes;
  action: TitleBarActionData;
  placement: StatusPlacement;
}) {
  const alignment =
    placement.side === StatusBarSide.RIGHT ? vscode.StatusBarAlignment.Right : vscode.StatusBarAlignment.Left;
  const item = vscode.window.createStatusBarItem(action.command, alignment, placement.priority);
  item.name = action.title;
  item.command = action.command;
  return item;
}

function showState({ item, state }: { item: StatusBarItem | undefined; state: TitleBarState }) {
  if (!item) {
    return;
  }

  item.text = statusText(state);
  item.tooltip = state.title;
  item.accessibilityInformation = { label: state.title };
  item.show();
}

function storedState({ context, action }: { context: ExtensionContext; action: TitleBarActionData }) {
  const stored: unknown = context.workspaceState.get(stateContextKey(action.command));
  const isKnown = isStateId(stored) && action.states.some(state => state.id === stored);
  return isKnown ? stored : initialStateOf(action);
}

/** Registers a title bar action entrypoint. */
export function titleBarAction({ vscode, definition, context }: Parameters<Register<"titleBarAction">>[0]) {
  if (!isTitleBarActionData(definition)) {
    throw new TypeError(`The title bar action "${String(Object(definition).command)}" is not well formed`);
  }

  const { command, states, places, run, onAction } = definition;
  const key = stateContextKey(command);
  const statusPlace = places.find(
    (placement): placement is StatusPlacement => placement.place === TitleBarPlace.STATUS_BAR
  );
  const item = statusPlace
    ? createItem({
        vscode,
        action: definition,
        placement: statusPlace
      })
    : undefined;
  let current = storedState({
    context,
    action: definition
  });
  let isDisposed = false;
  // Each change waits for the one before, so the last asked for is the one the menus and the item end on
  let applied: Promise<void> = Promise.resolve();

  function apply(stateId: string) {
    const state = states.find(candidate => candidate.id === stateId);
    if (!state) {
      return Promise.reject(new RangeError(`"${stateId}" is not a state of ${command}`));
    }

    current = stateId;
    applied = applied.then(async () => {
      if (isDisposed) {
        return;
      }

      showState({
        item,
        state
      });
      await vscode.commands.executeCommand("setContext", key, stateId);
      await context.workspaceState.update(key, stateId);
    });
    return applied;
  }

  const controller = {
    get state() {
      return current;
    },
    setState: apply
  };
  function invoke(...args: unknown[]) {
    return run({
      ...controller,
      state: current,
      args,
      context
    });
  }
  const registrations = [
    vscode.commands.registerCommand(command, invoke),
    ...states.map(state =>
      vscode.commands.registerCommand(
        stateCommand({
          command,
          stateId: state.id
        }),
        invoke
      )
    )
  ];
  apply(current).catch(error => console.error(`The state of ${command} could not be shown`, error));
  onAction?.(controller, context);
  return {
    dispose() {
      isDisposed = true;
      item?.dispose();
      for (const registration of registrations) {
        registration.dispose();
      }
    }
  };
}
