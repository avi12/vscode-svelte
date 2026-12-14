import { defineConfig } from "vscode-svelte/config";

const PORT = 5177;

export default defineConfig({
  dev: {
    server: {
      port: PORT
    }
  }
});
