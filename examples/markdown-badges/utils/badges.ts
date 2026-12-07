// The badges, and nothing of VS Code: the preview plugin and the public API both read this one list

/** The badge a `[!NAME]` mark in Markdown shows. */
export const BADGE = {
  NEW: "New",
  BETA: "Beta",
  DEPRECATED: "Deprecated"
} as const;

/** The name of a badge. */
type BadgeName = keyof typeof BADGE;

/** Whether `name` names a badge. */
export function isBadgeName(name: string): name is BadgeName {
  return Object.hasOwn(BADGE, name);
}

/** The marks `[!NAME]`, with the name captured. */
export const BADGE_MARK = /\[!(\w+)]/g;

/** How many badges `text` shows. */
export function countBadges(text: string) {
  return [...text.matchAll(BADGE_MARK)].filter(([, name = ""]) => isBadgeName(name)).length;
}
