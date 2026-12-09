// The messages between `vscode-svelte/window` in a page and the bridge `showPage` runs in the host. Both sides
// validate what they receive: a message crossing the webview boundary is untyped data
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

import { WINDOW_METHOD } from "./schema/names.ts";
import type { WindowMethod } from "./schema/names.ts";
import { inputBoxOptionsSchema, messageArgumentsSchema, openDialogOptionsSchema } from "./schema/ui.ts";
import { optionalText, progressOptionsSchema, quickPickItemSchema } from "./schema/ui.ts";
import { quickPickOptionsSchema, saveDialogOptionsSchema } from "./schema/ui.ts";
import { fileTargetSchema, settingSchema, showTextDocumentSchema, subscriptionSchema } from "./schema/workspace.ts";
import {
  deleteSchema,
  relayFetchSchema,
  transferSchema,
  updateConfigurationSchema,
  workspaceFolderPickSchema,
  writeFileSchema
} from "./schema/workspace.ts";

/** The key of every message of the window bridge, which keeps them apart from the extension's own. */
export const WINDOW_MESSAGE = "vscodeSvelteWindow";

function callOf<Method extends WindowMethod, Arguments extends z.ZodMiniType>({
  method,
  args
}: {
  method: Method;
  args: Arguments;
}) {
  return z.object({
    method: z.literal(method),
    args
  });
}

const callSchema = z.discriminatedUnion("method", [
  callOf({
    method: WINDOW_METHOD.SHOW_QUICK_PICK,
    args: z.object({
      items: z.array(quickPickItemSchema),
      options: quickPickOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_INPUT_BOX,
    args: z.object({
      options: inputBoxOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_INFORMATION_MESSAGE,
    args: messageArgumentsSchema
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_WARNING_MESSAGE,
    args: messageArgumentsSchema
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_ERROR_MESSAGE,
    args: messageArgumentsSchema
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_OPEN_DIALOG,
    args: z.object({
      options: openDialogOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_SAVE_DIALOG,
    args: z.object({
      options: saveDialogOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.WITH_PROGRESS,
    args: z.object({
      options: progressOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.ACTIVE_TEXT_EDITOR,
    args: z.object({})
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_TEXT_DOCUMENT,
    args: showTextDocumentSchema
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_WORKSPACE_FOLDER_PICK,
    args: z.object({
      options: workspaceFolderPickSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.ACTIVE_COLOR_THEME,
    args: z.object({})
  }),
  callOf({
    method: WINDOW_METHOD.UPDATE_CONFIGURATION,
    args: updateConfigurationSchema
  }),
  callOf({
    method: WINDOW_METHOD.STAT,
    args: fileTargetSchema
  }),
  callOf({
    method: WINDOW_METHOD.WRITE_FILE,
    args: writeFileSchema
  }),
  callOf({
    method: WINDOW_METHOD.CREATE_DIRECTORY,
    args: fileTargetSchema
  }),
  callOf({
    method: WINDOW_METHOD.DELETE,
    args: deleteSchema
  }),
  callOf({
    method: WINDOW_METHOD.RENAME,
    args: transferSchema
  }),
  callOf({
    method: WINDOW_METHOD.COPY,
    args: transferSchema
  }),
  callOf({
    method: WINDOW_METHOD.FETCH,
    args: relayFetchSchema
  }),
  callOf({
    method: WINDOW_METHOD.LANGUAGE,
    args: z.object({})
  }),
  callOf({
    method: WINDOW_METHOD.APP_NAME,
    args: z.object({})
  }),
  callOf({
    method: WINDOW_METHOD.UI_KIND,
    args: z.object({})
  }),
  callOf({
    method: WINDOW_METHOD.GET_CONFIGURATION,
    args: z.object({
      setting: settingSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.READ_FILE,
    args: fileTargetSchema
  }),
  callOf({
    method: WINDOW_METHOD.READ_DIRECTORY,
    args: fileTargetSchema
  }),
  callOf({
    method: WINDOW_METHOD.READ_CLIPBOARD,
    args: z.object({})
  }),
  callOf({
    method: WINDOW_METHOD.WRITE_CLIPBOARD,
    args: z.object({
      value: z.string()
    })
  }),
  callOf({
    method: WINDOW_METHOD.OPEN_EXTERNAL,
    args: z.object({
      target: z.string()
    })
  }),
  callOf({
    method: WINDOW_METHOD.EXECUTE_COMMAND,
    args: z.object({
      command: z.string(),
      rest: z.array(z.unknown())
    })
  })
]);

/** A call with its method's arguments. */
export type WindowCall = z.infer<typeof callSchema>;

/** The kinds of message a page sends the bridge. */
export const PAGE_KIND = {
  CALL: "call",
  PROGRESS_REPORT: "progressReport",
  PROGRESS_END: "progressEnd",
  SUBSCRIBE: "subscribe",
  UNSUBSCRIBE: "unsubscribe",
  /** Asked after a host swap: a call the new host does not run was lost with the old one. */
  CHECK: "check"
} as const;

/** The kinds of message the bridge sends a page. */
export const HOST_KIND = {
  RESULT: "result",
  FAILURE: "failure",
  PROGRESS_STARTED: "progressStarted",
  PROGRESS_CANCELLED: "progressCancelled",
  SUBSCRIBED: "subscribed",
  EVENT: "event"
} as const;

/** Which call or subscription of which page load a message is about. */
const address = {
  session: z.string(),
  id: z.int()
};

const pageMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    ...address,
    kind: z.literal(PAGE_KIND.CALL),
    call: callSchema
  }),
  z.object({
    ...address,
    kind: z.literal(PAGE_KIND.PROGRESS_REPORT),
    message: optionalText,
    increment: z.optional(z.number())
  }),
  z.object({
    ...address,
    kind: z.literal([PAGE_KIND.PROGRESS_END, PAGE_KIND.UNSUBSCRIBE, PAGE_KIND.CHECK])
  }),
  z.object({
    ...address,
    kind: z.literal(PAGE_KIND.SUBSCRIBE),
    subscription: subscriptionSchema
  })
]);

const hostMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    ...address,
    kind: z.literal([HOST_KIND.RESULT, HOST_KIND.EVENT]),
    value: z.optional(z.unknown())
  }),
  z.object({
    ...address,
    kind: z.literal(HOST_KIND.FAILURE),
    error: z.string()
  }),
  z.object({
    ...address,
    kind: z.literal([HOST_KIND.PROGRESS_STARTED, HOST_KIND.PROGRESS_CANCELLED, HOST_KIND.SUBSCRIBED])
  })
]);

/** A message a page sends the bridge, inside its envelope. */
export type WindowPageMessage = z.infer<typeof pageMessageSchema>;

/** A message the bridge sends a page, inside its envelope. */
export type WindowHostMessage = z.infer<typeof hostMessageSchema>;

/** Whether a message is the bridge's, valid or not, so it never reaches the extension's own listener. */
export const isWindowEnvelope = createGuard(z.object({ [WINDOW_MESSAGE]: z.object({}) }));

/** Guards what the host receives. */
export const isPageEnvelope = createGuard(z.object({ [WINDOW_MESSAGE]: pageMessageSchema }));

/** Guards what the page receives. */
export const isHostEnvelope = createGuard(z.object({ [WINDOW_MESSAGE]: hostMessageSchema }));

/** Reads which call an invalid message was about, so the page's promise can still be rejected. */
export const isAddressedEnvelope = createGuard(z.object({ [WINDOW_MESSAGE]: z.object(address) }));
