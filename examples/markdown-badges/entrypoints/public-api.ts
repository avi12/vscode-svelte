import { defineBackground } from "vscode-svelte/entrypoints";

import { api } from "@/utils/api.ts";

// Merged with what `preview-plugin.ts` returns: together they are the extension's `exports`
export default defineBackground({
  main: () => api
});
