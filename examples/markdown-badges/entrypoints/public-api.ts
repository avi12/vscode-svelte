import { defineExtension } from "vscode-svelte/entrypoint";

import { api } from "@/utils/api.ts";

// Merged with what `preview-plugin.ts` returns: together they are the extension's `exports`
export default defineExtension({
  activate: () => api
});
