// Joins the hook of a Svelte completions entrypoint to the Svelte language server's middleware
import type { Register } from "./registrations.ts";
import { joinSvelteMiddleware } from "./symbol-docs/svelte-middleware.ts";

/** Registers an entrypoint that hooks the Svelte language server's answers. */
export function svelteCompletions({ vscode, definition: { hook } }: Parameters<Register<"svelteCompletions">>[0]) {
  // The server may start later than this runs, so the join is waited for and undone once it is there
  const joined = joinSvelteMiddleware({
    vscode,
    hook
  });
  return {
    dispose: async () => (await joined)?.dispose()
  };
}
