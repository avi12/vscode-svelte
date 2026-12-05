import { defineCommand } from "vscode-svelte/entrypoint";

import { COMMAND, VIEW } from "@/utils/ids.ts";
import { revealNextTodo } from "@/utils/next-todo.ts";

export default defineCommand({
  command: COMMAND.NEXT_TODO,
  title: "Go to Next TODO",
  category: "Host Only",
  keybinding: "ctrl+alt+n",
  icon: "$(arrow-down)",
  menus: {
    "view/title": {
      when: `view == ${VIEW.TODOS}`,
      group: "navigation"
    }
  },
  callback: revealNextTodo
});
