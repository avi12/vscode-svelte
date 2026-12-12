// The items view: a fixed list, sorted by the order the sort action shows
import * as vscode from "vscode";

import { SortOrder } from "@/utils/ids.ts";

interface LabItem {
  name: string;
  added: number;
  size: number;
}

const ITEMS: readonly LabItem[] = [
  {
    name: "alpha.svelte",
    added: 3,
    size: 120
  },
  {
    name: "beta.ts",
    added: 1,
    size: 900
  },
  {
    name: "gamma.css",
    added: 2,
    size: 40
  }
];

const COMPARE = {
  [SortOrder.NAME]: (first: LabItem, second: LabItem) => first.name.localeCompare(second.name),
  [SortOrder.NEWEST]: (first: LabItem, second: LabItem) => second.added - first.added,
  [SortOrder.SIZE]: (first: LabItem, second: LabItem) => second.size - first.size
} as const;

/** The items view's provider, and the way to sort it anew. */
function createItemsTree() {
  const changed = new vscode.EventEmitter<undefined>();
  let order: SortOrder = SortOrder.NAME;
  return {
    onDidChangeTreeData: changed.event,
    getTreeItem: (item: LabItem) => new vscode.TreeItem(item.name),
    getChildren: () => ITEMS.toSorted(COMPARE[order]),
    sortBy(next: SortOrder) {
      order = next;
      changed.fire(undefined);
    }
  };
}

/** The one items tree, shared by the view and the sort action. */
export const itemsTree = createItemsTree();
