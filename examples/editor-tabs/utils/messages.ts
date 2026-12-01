// The message names and limits both sides use: plain constants, so importing them pulls in no validation code

/** Every message's `type`. */
export const MESSAGE = {
  /** Page to host: send the palette. On mount, and again after a host swap. */
  REQUEST_STATE: "requestState",
  /** Page to host: write these colors into the document. */
  SET_COLORS: "setColors",
  /** Host to page: the palette the document holds. */
  STATE: "state"
} as const;

/** The longest color name; the editor's name inputs take the same bound. */
export const MAX_NAME_LENGTH = 40;
