/** What `dev --web` cannot do, said as it starts. */
export const WEB_LIMITS = [
  "Contributions and manifest edits: pending until you reload the window",
  "Node builtins, and so `vscode-svelte/web`: an import of one fails with its name",
  "Web requests in flight do not survive a swap: a web worker has no relay process",
  "What code registers after an `await` is its entrypoint's only if one entrypoint imports the module",
  "A panel opened after an `await` in a command is not opened again by the new code",
  "Each dependency is bundled alone, so two that share a third get a copy each",
  "Workers, language and debug servers and TypeScript server plugins are not run or swapped",
  "Translations in `_locales`, and edits of vscode-svelte's web runtime: at the next window reload"
] as const;
