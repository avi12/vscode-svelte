// The entrypoint that takes part in what the Svelte language server lists and shows: its completions, resolved rows
// and hovers. The wrapper of the server's middleware is shared with the symbol docs; this only joins it
import { EntrypointKind } from "#entrypoint/kinds.ts";
import type { SvelteHook } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";

export type { SvelteHook } from "#runtime/entrypoints/symbol-docs/svelte-middleware.ts";

/**
 * An entrypoint that hooks the Svelte language server's answers, with nothing to register by hand: the hook joins on
 * activation and leaves when the entrypoint is swapped out or the extension deactivates. Nothing happens without the
 * Svelte extension.
 *
 * @example
 * export default defineSvelteCompletions({
 *   matches: document => document.fileName.endsWith(".svelte"),
 *   provide: ({ result }) => withoutDuplicates(result)
 * });
 */
export function defineSvelteCompletions(hook: SvelteHook) {
  return {
    hook,
    kind: EntrypointKind.SVELTE_COMPLETIONS
  } as const;
}
