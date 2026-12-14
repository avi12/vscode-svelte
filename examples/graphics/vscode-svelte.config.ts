import { defineConfig } from "vscode-svelte/config";

const PORT = 5178;

export default defineConfig({
  dev: {
    server: {
      port: PORT
    }
  }
});
