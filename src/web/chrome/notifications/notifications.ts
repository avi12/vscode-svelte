// `chrome.notifications` over VS Code's message toasts, which cannot be closed or changed once shown
import * as z from "zod";

import { publish } from "#web/core/channel.ts";
import { channelEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost } from "#web/core/host.ts";
import type { KeptState } from "#web/core/kept.ts";
import { parseOrThrow } from "#web/core/parse.ts";

/** Chrome's most buttons. */
const MAX_BUTTONS = 2;

/** The one template a toast can show. */
const TemplateType = { BASIC: "basic" } as const;

const options = z.strictObject({
  type: z.literal(TemplateType.BASIC),
  title: z.string(),
  message: z.string(),
  contextMessage: z.string().optional(),
  buttons: z
    .array(
      z.strictObject({
        title: z.string().min(1),
        iconUrl: z.string().optional()
      })
    )
    .max(MAX_BUTTONS)
    .optional(),
  // Chrome requires an icon and takes these, so code written for it passes them; a toast has no place for them
  iconUrl: z.string().optional(),
  priority: z.number().optional(),
  requireInteraction: z.boolean().optional()
});

/** The part of Chrome's `NotificationOptions` supported. */
export type NotificationOptions = z.input<typeof options>;

/** `chrome.notifications` for one generation. */
export function createNotifications({
  disposal,
  host,
  state
}: {
  disposal: Disposal;
  host: Pick<EditorHost, "showMessage">;
  state: KeptState["notifications"];
}) {
  async function show({ id, token, given }: { id: string; token: symbol; given: z.output<typeof options> }) {
    const titles = given.buttons?.map(({ title }) => title) ?? [];
    const choice = await host.showMessage({
      message: [given.title, given.message, given.contextMessage].filter(Boolean).join(" - "),
      buttons: titles
    });
    // A later notification of the same id replaced this one
    if (state.open.get(id) !== token) {
      return;
    }

    state.open.delete(id);

    if (choice !== undefined) {
      publish({
        channel: state.buttonClicked,
        args: [id, titles.indexOf(choice)]
      });
    }

    publish({
      channel: state.closed,
      args: [id, true]
    });
  }

  return {
    /** `create(options)` or `create(id, options)`; resolves with the id once the toast is asked for. */
    // Positional, as Chrome's is
    async create(...args: [options: NotificationOptions] | [id: string, options: NotificationOptions]) {
      const [givenId, given] = args.length === 1 ? ["", args[0]] : args;
      const parsed = parseOrThrow({
        schema: options,
        input: given
      });
      const id = givenId || `notification-${state.nextId++}`;
      const token = Symbol(id);
      state.open.set(id, token);
      void show({
        id,
        token,
        given: parsed
      }).catch(error => console.error(`The notification ${id} failed`, error));
      return id;
    },
    async getAll() {
      return Object.fromEntries([...state.open.keys()].map(id => [id, true] as const));
    },
    onButtonClicked: channelEvent({
      disposal,
      channel: state.buttonClicked
    }),
    onClosed: channelEvent({
      disposal,
      channel: state.closed
    })
  };
}
