// The message names both sides use: plain constants, so the page, which only sends, carries no validation code

/** Every message's `type`. */
export const MESSAGE = {
  /** Page to host: open the theme file at the value of `colorId`. */
  EDIT_COLOR: "editColor"
} as const;
