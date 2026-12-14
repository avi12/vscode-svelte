import { defineConfig } from "vscode-svelte/config";

const PORT = 5174;

export default defineConfig({
  dev: {
    server: {
      port: PORT
    }
  }
});
