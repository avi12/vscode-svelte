// The entrypoint of a command button at the top of an area: the editor's title bar, a view's title bar, the window's
// title bar, and the status bar. Each state has its own icon and title, so one action can be a toggle or a cycle
import type { ExtensionContext } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import type { TitleBarActionData } from "#runtime/entrypoints/title-bar/model.ts";

export { StatusBarSide, TitleBarPlace } from "#runtime/entrypoints/title-bar/model.ts";
export type { TitleBarActionData, TitleBarPlacement, TitleBarState } from "#runtime/entrypoints/title-bar/model.ts";

/** What an action's code holds: the current state, and the way to change it. */
export interface TitleBarActionController {
  /** The id of the state the buttons show now. */
  readonly state: string;
  /** Shows another state's icon and title everywhere the action is placed; resolves once they show. */
  setState(stateId: string): Promise<void>;
}

/** What a press of the action is given. */
export interface TitleBarActionEvent extends TitleBarActionController {
  /** What VS Code passed: the resource of the editor or the view element, when there is one. */
  args: unknown[];
  context: ExtensionContext;
}

/** A title bar action: its places and states, and what a press does. */
export interface TitleBarActionRegistration extends TitleBarActionData {
  /** Runs on a press in any place, or from the Command Palette. */
  run(event: TitleBarActionEvent): unknown;
  /** Gets the controller on activation, to change the state from elsewhere (a setting, an event). */
  onAction?(controller: TitleBarActionController, context: ExtensionContext): void;
}

/**
 * An entrypoint that puts a command button in the editor's, a view's or the window's title bar and in the status bar,
 * with an icon of any form and a title for each state. Each state is written into the manifest as its own command.
 *
 * @example
 * export default defineTitleBarAction({
 *   command: "lab.wrap", title: "Toggle Wrap", places: [{ place: TitleBarPlace.EDITOR_TITLE }],
 *   states: [{ id: "off", title: "Wrap", icon: "$(word-wrap)" }, { id: "on", title: "Unwrap", icon: { text: "W" } }],
 *   run: ({ state, setState }) => setState(state === "on" ? "off" : "on")
 * });
 */
export function defineTitleBarAction(registration: TitleBarActionRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TITLE_BAR_ACTION
  } as const;
}
