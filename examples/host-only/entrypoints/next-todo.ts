import { defineCommand } from "vscode-svelte/entrypoints";

import { COMMAND, VIEW } from "@/utils/ids.ts";
import { revealNextTodo } from "@/utils/next-todo.ts";

export default defineCommand({
  id: COMMAND.NEXT_TODO,
  title: "Go to Next TODO",
  category: "Host Only",
  shortcut: "ctrl+alt+n",
  icon: "$(arrow-down)",
  menus: {
    "view/title": {
      when: `view == ${VIEW.TODOS}`,
      group: "navigation"
    }
  },
  run: revealNextTodo
});
