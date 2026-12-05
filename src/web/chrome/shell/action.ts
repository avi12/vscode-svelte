// `chrome.action` as a status bar item: an icon with a title as its tooltip and a badge beside it
import * as z from "zod";

import { ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost, StatusItem } from "#web/core/host.ts";
import { parseOrThrow } from "#web/core/parse.ts";

const DEFAULT_ICON = "extensions";

/** How the status bar item looks. */
export interface ActionOptions {
  /** A codicon's name, such as `inbox`. */
  icon?: string;
  title?: string;
  isRight?: boolean;
  priority?: number;
}

const titleDetails = z.strictObject({ title: z.string() });
const badgeDetails = z.strictObject({ text: z.string() });

/** What `createAction` needs. */
export interface ActionParts {
  disposal: Disposal;
  host: Pick<EditorHost, "createStatusItem" | "registerCommand">;
  extensionId: string;
  defaultTitle: string;
  options: ActionOptions | undefined;
}

/** `chrome.action` for one generation. */
export function createAction({ disposal, host, extensionId, defaultTitle, options }: ActionParts) {
  let title = options?.title ?? defaultTitle;
  let badge = "";
  let isEnabled = true;
  let item: StatusItem | undefined;
  const command = `${extensionId}.chromeAction`;
  const onClicked = new ChromeEvent<[]>({
    disposal,
    source() {
      render();
      return () => undefined;
    }
  });

  /** Made at the first use, or at once when configured. */
  function create() {
    const registration = host.registerCommand({
      command,
      callback() {
        if (isEnabled) {
          onClicked.dispatch();
        }
      }
    });
    const created = host.createStatusItem({
      id: command,
      isRight: options?.isRight ?? true,
      priority: options?.priority
    });
    disposal.add(() => {
      registration.dispose();
      created.dispose();
    });
    return created;
  }

  function render() {
    item ??= create();
    item.text = [`$(${options?.icon ?? DEFAULT_ICON})`, badge].filter(Boolean).join(" ");
    item.tooltip = title;
    item.command = isEnabled ? command : undefined;
    item.show();
  }

  if (options !== undefined) {
    render();
  }

  return {
    async setTitle(details: { title: string }) {
      ({ title } = parseOrThrow({
        schema: titleDetails,
        input: details
      }));
      render();
    },
    async getTitle() {
      return title;
    },
    async setBadgeText(details: { text: string }) {
      badge = parseOrThrow({
        schema: badgeDetails,
        input: details
      }).text;
      render();
    },
    async getBadgeText() {
      return badge;
    },
    async enable() {
      isEnabled = true;
      render();
    },
    async disable() {
      isEnabled = false;
      render();
    },
    async isEnabled() {
      return isEnabled;
    },
    onClicked
  };
}
