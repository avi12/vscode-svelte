import { defineConfig } from "vscode-svelte/config";

const PORT = 5176;

export default defineConfig({
  dev: {
    server: {
      port: PORT
    }
  }
});
