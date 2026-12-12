import { defineCommand } from "vscode-svelte/entrypoint";

import { openAgent } from "@/utils/agent.ts";
import { COMMAND } from "@/utils/ids.ts";

export default defineCommand({
  command: COMMAND.OPEN_AGENT,
  title: "Open Agent Terminal",
  category: "Terminal Lab",
  icon: "$(sparkle)",
  callback: openAgent
});
