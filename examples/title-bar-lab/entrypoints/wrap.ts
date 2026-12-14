import * as vscode from "vscode";
// A toggle in the editor's title bar and the status bar: word wrap, with an image of its own for each state
import { defineTitleBarAction, StatusBarSide, TitleBarPlace } from "vscode-svelte/entrypoints";

import { COMMAND } from "@/utils/ids.ts";

/** Where the item sits among the right side's items: higher is further left. */
const STATUS_PRIORITY = 100;

const WrapState = {
  OFF: "off",
  ON: "on"
} as const;

export default defineTitleBarAction({
  command: COMMAND.WRAP,
  title: "Toggle Word Wrap",
  category: "Title Bar Lab",
  states: [
    {
      id: WrapState.OFF,
      title: "Wrap Lines",
      icon: "assets/sun.svg",
      text: "No Wrap"
    },
    {
      id: WrapState.ON,
      title: "Unwrap Lines",
      icon: "assets/moon.svg",
      text: "Wrap"
    }
  ],
  places: [
    {
      place: TitleBarPlace.EDITOR_TITLE,
      order: 1
    },
    {
      place: TitleBarPlace.STATUS_BAR,
      side: StatusBarSide.RIGHT,
      priority: STATUS_PRIORITY
    }
  ],
  async run({ state, setState }) {
    await vscode.commands.executeCommand("editor.action.toggleWordWrap");
    await setState(state === WrapState.ON ? WrapState.OFF : WrapState.ON);
  }
});
