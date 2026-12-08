import { defineExtension } from "vscode-svelte/entrypoint";

import { refresh } from "./repo-request.ts";

const MINUTE_IN_MS = 60_000;
const POLL_MINUTES = 5;

// Nothing disposes this interval: `dev` ends the swapped-out version's timers itself, so edits never stack polls, and a
// built extension loses it with its process
export default defineExtension({
  activate() {
    void refresh();
    setInterval(refresh, POLL_MINUTES * MINUTE_IN_MS);
  }
});
