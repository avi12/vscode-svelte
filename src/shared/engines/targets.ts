// What each build compiles for, from the oldest engines the extension supports
import type { OldestEngines } from "./oldest-engines.ts";

/**
 * The newest Node without `using`; every list of a script holds this one or an older one. Rolldown 1.5 loses the
 * disposal of a module's own `using` when it stays as written (it joins several modules in one scope), and what it is
 * lowered to is right.
 */
const NODE_WITHOUT_USING = 22;
/** The other browsers vscode.dev runs in, where the web extension host is a worker of the browser itself. */
const OTHER_BROWSERS = ["firefox140", "safari18.4"];
/**
 * A browser with none of what only Chrome has, so a stylesheet's minifier writes nothing that Chrome alone would have
 * to read: for Chrome alone Lightning CSS 1.33 puts `animation-timeline` in the `animation` shorthand, which no Chrome
 * accepts.
 */
const PLAIN_BROWSER = "firefox255";

/** The targets of each kind of build, as Vite's `build.target` and `build.cssTarget` take them. */
export function targetsFor({ chromium, node }: OldestEngines) {
  const chrome = `chrome${chromium}`;
  const withoutUsing = `node${NODE_WITHOUT_USING}`;
  return {
    /** A bundle of the Node extension host, on the desktop and on a remote server. */
    node: [chrome, `node${Math.min(Number.parseInt(node, 10), NODE_WITHOUT_USING)}`],
    /** The bundle of the web extension host. */
    web: [chrome, ...OTHER_BROWSERS, withoutUsing],
    /** The script of a page. */
    page: [chrome, withoutUsing],
    /** The stylesheets of a page. */
    css: [chrome, PLAIN_BROWSER]
  };
}
