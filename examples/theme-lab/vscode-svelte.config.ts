import { defineConfig } from "vscode-svelte/config";

const PORT = 5175;

export default defineConfig({
  dev: {
    server: {
      port: PORT
    }
  }
});
