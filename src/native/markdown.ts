// Markdown for tooltips and hovers that can show codicons and run only the commands it names
import { MarkdownString } from "vscode";

/** What {@link markdownTooltip} makes Markdown of. */
export interface MarkdownTooltip {
  /** Markdown; `$(name)` shows a codicon, and a `command:` link runs only a command of `commands`. */
  markdown: string;
  /** The command ids a `command:` link in the text may run; none when omitted. */
  commands?: readonly string[];
}

/** VS Code's `MarkdownString` for `markdown`, with no raw HTML and with commands only as named. */
export function markdownTooltip({ markdown, commands = [] }: MarkdownTooltip) {
  const text = new MarkdownString(markdown, true);
  text.supportHtml = false;
  text.isTrusted = commands.length === 0 ? false : { enabledCommands: [...commands] };
  return text;
}
