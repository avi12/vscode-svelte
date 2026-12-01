// The identifiers package.json contributes, which the host modules name through these constants only

/** The commands of `contributes.commands`. */
export const COMMAND = {
  INCREMENT: "counterView.increment",
  RESET: "counterView.reset"
} as const;

/** The webview view of `contributes.views`. */
export const COUNTER_VIEW = "counterView.counter";

/** The page the view shows: `pages/counter/main.ts`. */
export const COUNTER_PAGE = "counter";
