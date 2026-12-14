// A cycle in a view's title bar: each press sorts the items by the next order, and the button shows the order now
import { defineTitleBarAction, TitleBarPlace } from "vscode-svelte/entrypoints";

import { COMMAND, SortOrder, VIEW } from "@/utils/ids.ts";
import { itemsTree } from "@/utils/items.ts";

const ORDERS = Object.values(SortOrder);

export default defineTitleBarAction({
  command: COMMAND.SORT,
  title: "Sort Items",
  category: "Title Bar Lab",
  states: [
    {
      id: SortOrder.NAME,
      title: "Sorted by Name",
      icon: "$(case-sensitive)"
    },
    {
      id: SortOrder.NEWEST,
      title: "Sorted by Newest",
      icon: {
        codicon: "history"
      }
    },
    {
      id: SortOrder.SIZE,
      title: "Sorted by Size",
      icon: "$(file-binary)"
    }
  ],
  places: [
    {
      place: TitleBarPlace.VIEW_TITLE,
      viewId: VIEW.ITEMS
    }
  ],
  async run({ state, setState }) {
    const next = ORDERS[(ORDERS.findIndex(order => order === state) + 1) % ORDERS.length] ?? SortOrder.NAME;
    itemsTree.sortBy(next);
    await setState(next);
  },
  onAction: ({ state }) => itemsTree.sortBy(ORDERS.find(order => order === state) ?? SortOrder.NAME)
});
