// A tree view's data provider made from plain data: describe each node, list its children, ask for a refresh
import { EventEmitter, ThemeColor, ThemeIcon, TreeItem, TreeItemCheckboxState, TreeItemCollapsibleState } from "vscode";
import type { Command, TreeDataProvider } from "vscode";

import { markdownTooltip } from "#native/common/markdown.ts";
import type { MarkdownTooltip } from "#native/common/markdown.ts";

/** Whether a node has children, and how it shows at first. */
export const NodeChildren = {
  COLLAPSED: "collapsed",
  EXPANDED: "expanded",
  NONE: "none"
} as const;

/** One of {@link NodeChildren}'s values. */
export type NodeChildren = (typeof NodeChildren)[keyof typeof NodeChildren];

/** How a node looks, from its data. */
export interface NodeView {
  /** Identifies the node across refreshes, so VS Code keeps it expanded and selected. */
  id: string;
  label: string;
  description?: string;
  tooltip?: MarkdownTooltip | string;
  /** A codicon's name. */
  iconId?: string;
  /** A theme color's id (`charts.green`) for the codicon of `iconId`. */
  iconColor?: string;
  /** Draws the whole label highlighted, as VS Code draws a search match. */
  isHighlighted?: boolean;
  /** Gives the node a checkbox, ticked or not; the tree view's `onDidChangeCheckboxState` says when it is clicked. */
  isChecked?: boolean;
  /** Names the node's kind in `when` clauses of menus (`viewItem == ...`). */
  contextValue?: string;
  /** Runs when the node is clicked. */
  command?: Command;
  /** Whether the node has children, and how it shows at first. */
  children?: NodeChildren;
}

/** What {@link createDataTree} works on. */
export interface DataTree<Node> {
  /** The top nodes. */
  roots(): Node[] | PromiseLike<Node[]>;
  /** The nodes under `node`; only asked for a node whose view says it has children. */
  childrenOf(node: Node): Node[] | PromiseLike<Node[]>;
  describe(node: Node): NodeView;
  /** The node above `node`, or `undefined` for a top one: `TreeView.reveal` works only with it. */
  parentOf?(node: Node): Node | undefined;
}

/**
 * The provider for `window.createTreeView`, and `refresh`, which redraws one node and its children, or the whole tree
 * with no node.
 */
export function createDataTree<Node>({ roots, childrenOf, describe, parentOf }: DataTree<Node>) {
  const changed = new EventEmitter<Node | undefined>();
  const states = {
    [NodeChildren.COLLAPSED]: TreeItemCollapsibleState.Collapsed,
    [NodeChildren.EXPANDED]: TreeItemCollapsibleState.Expanded,
    [NodeChildren.NONE]: TreeItemCollapsibleState.None
  };
  const provider: TreeDataProvider<Node> = {
    onDidChangeTreeData: changed.event,
    getChildren: node => (node === undefined ? roots() : childrenOf(node)),
    ...(parentOf === undefined ? {} : { getParent: parentOf }),
    getTreeItem(node) {
      const {
        id,
        label,
        description,
        tooltip,
        iconId,
        iconColor,
        isHighlighted,
        isChecked,
        contextValue,
        command,
        children = NodeChildren.NONE
      } = describe(node);
      const shown = isHighlighted
        ? {
            label,
            highlights: [[0, label.length] satisfies [number, number]]
          }
        : label;
      const item = new TreeItem(shown, states[children]);
      item.id = id;
      Object.assign(item, {
        ...(description === undefined ? {} : { description }),
        ...(tooltip === undefined ? {} : { tooltip: typeof tooltip === "string" ? tooltip : markdownTooltip(tooltip) }),
        ...(iconId === undefined
          ? {}
          : { iconPath: new ThemeIcon(iconId, iconColor === undefined ? undefined : new ThemeColor(iconColor)) }),
        ...(isChecked === undefined
          ? {}
          : { checkboxState: isChecked ? TreeItemCheckboxState.Checked : TreeItemCheckboxState.Unchecked }),
        ...(contextValue === undefined ? {} : { contextValue }),
        ...(command === undefined ? {} : { command })
      });
      return item;
    }
  };
  return {
    provider,
    refresh: (node?: Node) => changed.fire(node),
    dispose: () => changed.dispose()
  };
}
