import { StatusBarAlignment, window } from "vscode";

import { HOST_ITEM } from "./ids.ts";

/** A status bar item naming where this code runs. */
export function createHostItem(host: string) {
  const item = window.createStatusBarItem(HOST_ITEM, StatusBarAlignment.Left);
  item.text = `$(server) ${host}`;
  item.show();
  return item;
}
