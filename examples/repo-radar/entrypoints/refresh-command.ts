import { defineCommand } from "vscode-svelte/entrypoints";

import { REFRESH_COMMAND } from "@/utils/ids.ts";

import { refresh } from "./repo-request.ts";

export default defineCommand({
  id: REFRESH_COMMAND,
  title: "Refresh",
  category: "Repo Radar",
  icon: "$(refresh)",
  run: refresh
});
