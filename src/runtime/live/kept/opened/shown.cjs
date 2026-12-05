// @ts-check
// What the user saw in a quick pick or an input box, read from one version's box and put back for the next.
"use strict";

/**
 * What is read and restored of a quick pick or an input box.
 * @typedef {import("../../disposables.cjs").Disposable & {
 *   value?: string,
 *   items?: readonly import("vscode").QuickPickItem[],
 *   canSelectMany?: boolean,
 *   activeItems?: readonly import("vscode").QuickPickItem[],
 *   selectedItems?: readonly import("vscode").QuickPickItem[],
 *   show?(): void,
 *   onDidHide?(listener: () => void): unknown
 * }} Box
 */
/**
 * What the user saw in an open box.
 * @typedef {{ value: string | undefined, active: string[], selected: string[] }} Shown
 */
/**
 * What names a row across versions, whose item objects differ.
 * @param {import("vscode").QuickPickItem} item
 */
function rowOf({ label, description, detail }) {
  return JSON.stringify([label, description, detail]);
}

/**
 * Puts the user back on the rows they were on, among the items the box has now.
 * @param {{ box: Box, shown: Shown }} parts
 */
function restoreRows({ box, shown }) {
  const { items } = box;
  if (items === undefined) {
    return;
  }

  /** @param {string[]} rows */
  function itemsOf(rows) {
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

/** @param {Box} box */
function shownIn(box) {
  return {
    value: box.value,
    active: (box.activeItems ?? []).map(rowOf),
    selected: (box.selectedItems ?? []).map(rowOf)
  };
}

module.exports = {
  restoreRows,
  shownIn
};
