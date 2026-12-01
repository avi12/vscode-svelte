// The message names and limits both sides use: plain constants, so importing them pulls in no validation code

/** Every message's `type`. */
export const MESSAGE = {
  /** Page to host: send the count. On mount, and again after a host swap. */
  REQUEST_STATE: "requestState",
  /** Page to host: add `by` to the count. */
  INCREMENT: "increment",
  /** Page to host: set the count back to zero. */
  RESET: "reset",
  /** Host to page: the authoritative count. */
  STATE: "state"
} as const;

/** The largest step the page may add at once; its step input takes the same bound. */
export const MAX_STEP = 100;
