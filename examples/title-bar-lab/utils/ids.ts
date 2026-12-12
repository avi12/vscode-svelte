// The identifiers the entrypoints contribute, which the host modules name through these constants only

/** The commands of the title bar actions. */
export const COMMAND = {
  WRAP: "titleBarLab.wrap",
  SORT: "titleBarLab.sort",
  FOCUS: "titleBarLab.focus"
} as const;

/** The view container, in the activity bar. */
export const VIEW_CONTAINER = "titleBarLab";

/** The views of the container. */
export const VIEW = {
  ITEMS: "titleBarLab.items"
} as const;

/** The orders the items view cycles through, which are also the sort action's states. */
export const SortOrder = {
  NAME: "name",
  NEWEST: "newest",
  SIZE: "size"
} as const;

/** One of {@link SortOrder}'s values. */
export type SortOrder = (typeof SortOrder)[keyof typeof SortOrder];
