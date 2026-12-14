import { defineTreeView } from "vscode-svelte/entrypoints";

import { VIEW, VIEW_CONTAINER } from "@/utils/ids.ts";
import { createTodoTree } from "@/utils/todo-tree.ts";

export default defineTreeView({
  viewId: VIEW.TODOS,
  createProvider: createTodoTree,
  view: {
    name: "TODOs",
    container: VIEW_CONTAINER
  }
});
