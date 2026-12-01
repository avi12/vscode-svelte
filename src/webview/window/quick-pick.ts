// `window.showQuickPick` of `vscode-svelte/window`
import * as zod from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

import { requestHost } from "./client.ts";
import { WINDOW_METHOD } from "./protocol.ts";
import type { QuickPickItemKind } from "./protocol.ts";

/** VS Code's `QuickPickItem`, without icons and buttons. Further properties stay in the page. */
export interface QuickPickItem {
  label: string;
  kind?: (typeof QuickPickItemKind)[keyof typeof QuickPickItemKind];
  description?: string;
  detail?: string;
  picked?: boolean;
  alwaysShow?: boolean;
}

/** VS Code's `QuickPickOptions`, without `onDidSelectItem`. */
export interface QuickPickOptions {
  title?: string;
  placeHolder?: string;
  canPickMany?: boolean;
  ignoreFocusOut?: boolean;
  matchOnDescription?: boolean;
  matchOnDetail?: boolean;
}

type Items<Item> = readonly Item[] | PromiseLike<readonly Item[]>;

const isChoice = createGuard(zod.optional(zod.union([zod.int(), zod.array(zod.int())])));

/** What the host needs of an item; the item's other properties stay in the page. */
function offeredItem(item: string | QuickPickItem) {
  if (typeof item === "string") {
    return { label: item };
  }

  const { label, kind, description, detail, picked, alwaysShow } = item;
  return {
    label,
    kind,
    description,
    detail,
    picked,
    alwaysShow
  };
}

/** Shows a quick pick; resolves with the page's own item or items, `undefined` when dismissed. */
export function showQuickPick<Item extends string | QuickPickItem>(
  items: Items<Item>,
  options: QuickPickOptions & { canPickMany: true }
): Promise<Item[] | undefined>;
export function showQuickPick<Item extends string | QuickPickItem>(
  items: Items<Item>,
  options?: QuickPickOptions
): Promise<Item | undefined>;
export async function showQuickPick<Item extends string | QuickPickItem>(
  items: Items<Item>,
  options: QuickPickOptions = {}
) {
  const offered = await items;
  const choice = await requestHost({
    call: {
      method: WINDOW_METHOD.SHOW_QUICK_PICK,
      args: {
        items: offered.map(offeredItem),
        options
      }
    },
    isAnswer: isChoice
  });
  if (Array.isArray(choice)) {
    return choice.flatMap(index => offered[index] ?? []);
  }

  return choice === undefined ? undefined : offered[choice];
}
