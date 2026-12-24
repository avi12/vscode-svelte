import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { latestSyntax } from "vscode-svelte/vite";

// Vite requires the config as the default export; vscode-svelte sets the root and `entrypoints`
export default defineConfig({
  // With the second, svelte-check and the editor take `using` in a component, as vscode-svelte does
  plugins: [svelte(), latestSyntax()]
});
