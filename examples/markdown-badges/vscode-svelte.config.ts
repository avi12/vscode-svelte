import { defineConfig } from "vscode-svelte/config";

// `dev` activates by this extension's events, as the published one does: here, when a preview first asks for the plugin
export default defineConfig({
  lazyActivation: true
});
