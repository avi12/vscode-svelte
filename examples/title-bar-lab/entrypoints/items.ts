import { defineTreeDataProvider } from "vscode-svelte/entrypoint";

import { VIEW, VIEW_CONTAINER } from "@/utils/ids.ts";
import { itemsTree } from "@/utils/items.ts";

export default defineTreeDataProvider({
  viewId: VIEW.ITEMS,
  createProvider: () => itemsTree,
  view: {
    name: "Items",
    container: VIEW_CONTAINER
  }
});
