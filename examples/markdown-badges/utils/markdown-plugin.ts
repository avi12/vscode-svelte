import { BADGE, BADGE_MARK, isBadgeName } from "./badges.ts";

/** The part of a markdown-it instance the plugin uses. */
export interface MarkdownIt {
  utils: { escapeHtml(text: string): string };
  renderer: {
    rules: {
      text?: (
        tokens: readonly {
          content: string;
        }[],
        index: number
      ) => string;
    };
  };
}

/** A markdown-it plugin: text such as `[!NEW]` becomes a badge. */
export function badgePlugin(markdown: MarkdownIt) {
  markdown.renderer.rules.text = (tokens, index) =>
    markdown.utils
      .escapeHtml(tokens[index]?.content ?? "")
      .replaceAll(BADGE_MARK, (mark, name: string) => (isBadgeName(name) ? `<kbd>${BADGE[name]}</kbd>` : mark));
  return markdown;
}
