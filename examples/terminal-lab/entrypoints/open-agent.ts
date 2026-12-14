import { defineCommand } from "vscode-svelte/entrypoints";

import { openAgent } from "@/utils/agent.ts";
import { COMMAND } from "@/utils/ids.ts";

export default defineCommand({
  id: COMMAND.OPEN_AGENT,
  title: "Open Agent Terminal",
  category: "Terminal Lab",
  icon: "$(sparkle)",
  run: openAgent
});
