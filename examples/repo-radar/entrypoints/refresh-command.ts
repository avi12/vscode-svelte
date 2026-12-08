import { defineCommand } from "vscode-svelte/entrypoint";

import { REFRESH_COMMAND } from "@/utils/ids.ts";

import { refresh } from "./repo-request.ts";

export default defineCommand({
  command: REFRESH_COMMAND,
  title: "Refresh",
  category: "Repo Radar",
  icon: "$(refresh)",
  callback: refresh
});
