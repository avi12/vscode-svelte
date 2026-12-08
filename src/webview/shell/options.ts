// The options a page's webview gets: what a page needs, merged with what the caller set on the webview or passed

import type { Uri, WebviewOptions } from "vscode";

/** Webview options a caller may add to a page's; scripts are always on, and the built pages always a local root. */
export type PageOptions = Omit<WebviewOptions, "enableScripts">;

/**
 * On the options this module wrote: those they were merged from. A symbol every host generation shares, so merging
 * again starts from what the caller set, and an option the new code no longer passes goes away.
 */
const BASE: unique symbol = Symbol.for("vscode-svelte.page-options-base");

type Written = WebviewOptions & { [BASE]?: WebviewOptions };

/** What the caller asks of one webview. */
interface Merging {
  /** The webview's options as they are now. */
  current: Written | undefined;
  /** The built pages' folder. */
  pagesRoot: Uri;
  options?: PageOptions | undefined;
}

/** The options to set on a page's webview. */
export function mergedOptions({ current = {}, pagesRoot, options = {} }: Merging) {
  const base = current[BASE] ?? current;
  const roots = [pagesRoot, ...(base.localResourceRoots ?? []), ...(options.localResourceRoots ?? [])];
  const merged: Written = {
    ...base,
    ...options,
    enableScripts: true,
    localResourceRoots: [...new Map(roots.map(root => [root.toString(), root])).values()]
  };
  // Not enumerable: VS Code neither sends nor compares it
  return Object.defineProperty(merged, BASE, { value: base });
}
