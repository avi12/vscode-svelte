import { defineTreeDataProvider } from "vscode-svelte/entrypoint";

import { VIEW, VIEW_CONTAINER } from "@/utils/ids.ts";
import { createTodoTree } from "@/utils/todo-tree.ts";

export default defineTreeDataProvider({
  viewId: VIEW.TODOS,
  createProvider: createTodoTree,
  view: {
    name: "TODOs",
    container: VIEW_CONTAINER
  }
});
