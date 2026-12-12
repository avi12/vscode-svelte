import { defineCommand } from "vscode-svelte/entrypoint";

import { sendSelection } from "@/utils/agent.ts";
import { COMMAND } from "@/utils/ids.ts";

export default defineCommand({
  command: COMMAND.SEND_SELECTION,
  title: "Send Selection to Agent",
  category: "Terminal Lab",
  keybinding: {
    key: "ctrl+alt+k",
    mac: "cmd+alt+k",
    when: "editorTextFocus && editorHasSelection"
  },
  callback: sendSelection
});
