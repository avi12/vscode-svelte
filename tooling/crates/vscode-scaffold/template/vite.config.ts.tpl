import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

// Vite requires the config as the default export; vscode-svelte sets the root and `entrypoints`
export default defineConfig({
  plugins: [svelte()]
});
