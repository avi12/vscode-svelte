// `window.show*Message` of `vscode-svelte/window`
import * as zod from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

import { requestHost } from "./client.ts";
import type { WINDOW_METHOD } from "./protocol.ts";

/** VS Code's `MessageOptions`. */
export interface MessageOptions {
  modal?: boolean;
  detail?: string;
}

/** VS Code's `MessageItem`. */
export interface MessageItem {
  title: string;
  isCloseAffordance?: boolean;
}

type MessageMethod =
  | typeof WINDOW_METHOD.SHOW_INFORMATION_MESSAGE
  | typeof WINDOW_METHOD.SHOW_WARNING_MESSAGE
  | typeof WINDOW_METHOD.SHOW_ERROR_MESSAGE;

const isIndex = createGuard(zod.optional(zod.int()));

function isItem(value: string | MessageItem | MessageOptions): value is string | MessageItem {
  return typeof value === "string" || "title" in value;
}

/** What the host needs of an item; the item's other properties stay in the page. */
function offeredItem(item: string | MessageItem) {
  if (typeof item === "string") {
    return { title: item };
  }

  const { title, isCloseAffordance } = item;
  return {
    title,
    isCloseAffordance
  };
}

/** Makes the page's function for one severity, with `@types/vscode`'s signatures; the item chosen is the page's own. */
export function messageFunction(method: MessageMethod) {
  function show<Item extends string>(message: string, ...items: Item[]): Promise<Item | undefined>;
  function show<Item extends string>(
    message: string,
    options: MessageOptions,
    ...items: Item[]
  ): Promise<Item | undefined>;
  function show<Item extends MessageItem>(message: string, ...items: Item[]): Promise<Item | undefined>;
  function show<Item extends MessageItem>(
    message: string,
    options: MessageOptions,
    ...items: Item[]
  ): Promise<Item | undefined>;
  async function show(message: string, ...rest: (string | MessageItem | MessageOptions)[]) {
    const [first] = rest;
    const options = first === undefined || isItem(first) ? {} : first;
    const items = rest.filter(isItem);
    const index = await requestHost({
      call: {
        method,
        args: {
          message,
          options,
          items: items.map(offeredItem)
        }
      },
      isAnswer: isIndex
    });
    return index === undefined ? undefined : items[index];
  }

  return show;
}
