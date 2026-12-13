// Takes part in what the Svelte language server lists and shows, through the middleware of its client. The one wrapper
// is shared with the symbol docs, so two extensions never fight over it
import * as vscode from "vscode";

import { joinSvelteMiddleware } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";
import type { SvelteHook } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";

export type { SvelteCompletions, SvelteHook, SvelteHover } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";

/**
 * Joins a hook to the Svelte language server's completions, resolved rows and hovers. Dispose what it returns, such as
 * through `context.subscriptions`, and the hook leaves; the wrapper in the middleware stays and is joined again by the
 * next call, also after a hot swap. Without the Svelte extension nothing is joined and `undefined` is returned.
 *
 * @example
 *   const joined = await hookSvelteCompletions({
 *     provide: ({ result }) => withoutOwnNames(result),
 *     resolve: ({ asked, resolved }) => keepPreview({ asked, resolved })
 *   });
 *   if (joined) context.subscriptions.push(joined);
 * @param hook - What to change in the server's answers; every method is optional.
 * @returns A disposable that removes the hook, or `undefined` when the Svelte extension has no client to join.
 */
export function hookSvelteCompletions(hook: SvelteHook) {
  return joinSvelteMiddleware({
    vscode,
    hook
  });
}
