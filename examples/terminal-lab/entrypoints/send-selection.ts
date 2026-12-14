import { defineCommand } from "vscode-svelte/entrypoints";

import { sendSelection } from "@/utils/agent.ts";
import { COMMAND } from "@/utils/ids.ts";

export default defineCommand({
  id: COMMAND.SEND_SELECTION,
  title: "Send Selection to Agent",
  category: "Terminal Lab",
  shortcut: {
    key: "Ctrl+Alt+K",
    mac: "Command+Alt+K",
    when: "editorTextFocus && editorHasSelection"
  },
  run: sendSelection
});
