import { defineCommand } from "vscode-svelte/entrypoint";

import { COMMAND } from "@/utils/ids.ts";
import { revealNextTodo } from "@/utils/next-todo.ts";

export default defineCommand({
  command: COMMAND.NEXT_TODO,
  callback: revealNextTodo
});
