import { defineTreeView } from "vscode-svelte/entrypoints";

import { VIEW, VIEW_CONTAINER } from "@/utils/ids.ts";
import { itemsTree } from "@/utils/items.ts";

export default defineTreeView({
  viewId: VIEW.ITEMS,
  createProvider: () => itemsTree,
  view: {
    name: "Items",
    container: VIEW_CONTAINER
  }
});
