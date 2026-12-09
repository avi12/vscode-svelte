// What the user saw in a quick pick or an input box, read from one version's box and put back for the next.

import type { QuickPickItem } from "vscode";

import type { Disposable } from "#runtime/live/generation/disposables.ts";

/** What is read and restored of a quick pick or an input box. */
export type Box = Disposable & {
  value?: string;
  items?: readonly QuickPickItem[];
  canSelectMany?: boolean;
  activeItems?: readonly QuickPickItem[];
  selectedItems?: readonly QuickPickItem[];
  show?(): void;
  onDidHide?(listener: () => void): unknown;
};
/** What the user saw in an open box. */
export interface Shown {
  value: string | undefined;
  active: string[];
  selected: string[];
}
/** What names a row across versions, whose item objects differ. */
function rowOf({ label, description, detail }: QuickPickItem) {
  return JSON.stringify([label, description, detail]);
}

/** Puts the user back on the rows they were on, among the items the box has now. */
export function restoreRows({ box, shown }: { box: Box; shown: Shown }) {
  const { items } = box;
  if (items === undefined) {
    return;
  }

  function itemsOf(rows: string[]) {
    return (items ?? []).filter(item => rows.includes(rowOf(item)));
  }

  // Only a multi-select has a selection to keep: selecting in any other quick pick is picking
  if (box.canSelectMany === true) {
    box.selectedItems = itemsOf(shown.selected);
  }

  const active = itemsOf(shown.active);
  if (active.length > 0) {
    box.activeItems = active;
  }
}

/** Reads what the user sees in a box. */
export function shownIn(box: Box) {
  return {
    value: box.value,
    active: (box.activeItems ?? []).map(rowOf),
    selected: (box.selectedItems ?? []).map(rowOf)
  };
}
