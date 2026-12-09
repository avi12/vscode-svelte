// What a status bar item shows, from plain data: text with a codicon, a severity colour and a Markdown tooltip
import { ThemeColor } from "vscode";
import type { StatusBarItem } from "vscode";

import { markdownTooltip } from "#native/common/markdown.ts";
import type { MarkdownTooltip } from "#native/common/markdown.ts";

/** How the item stands out: VS Code colours the whole item for these two only. */
export const Standing = {
  NORMAL: "normal",
  WARNING: "warning",
  ERROR: "error"
} as const;

/** One of {@link Standing}'s values. */
export type Standing = (typeof Standing)[keyof typeof Standing];

/** What the item shows. */
export interface StatusView {
  /** A codicon's name shown before the text. */
  iconId?: string;
  text: string;
  tooltip?: MarkdownTooltip | string;
  standing?: Standing;
  /** The command that runs when the item is clicked. */
  command?: string;
}

/** Makes `item` show `view`, replacing whatever it showed. */
export function showStatus({
  item,
  view: { iconId, text, tooltip, standing = Standing.NORMAL, command }
}: {
  item: StatusBarItem;
  view: StatusView;
}) {
  const backgrounds = {
    [Standing.NORMAL]: undefined,
    [Standing.WARNING]: new ThemeColor("statusBarItem.warningBackground"),
    [Standing.ERROR]: new ThemeColor("statusBarItem.errorBackground")
  };
  item.text = iconId === undefined ? text : `$(${iconId}) ${text}`;
  item.tooltip = typeof tooltip === "object" ? markdownTooltip(tooltip) : tooltip;
  item.backgroundColor = backgrounds[standing];
  item.command = command;
}
