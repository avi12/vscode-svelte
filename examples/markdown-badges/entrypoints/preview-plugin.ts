import { defineExtension } from "vscode-svelte/entrypoint";

import { badgePlugin } from "@/utils/markdown-plugin.ts";
import type { MarkdownIt } from "@/utils/markdown-plugin.ts";

// VS Code's built-in Markdown preview calls this, since package.json contributes `markdown.markdownItPlugins`
export default defineExtension({
  activate: () => ({
    extendMarkdownIt: (markdown: MarkdownIt) => badgePlugin(markdown)
  })
});
