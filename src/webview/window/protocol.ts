// The messages between `vscode-svelte/window` in a page and the bridge `showPage` runs in the host. Both sides
// validate what they receive: a message crossing the webview boundary is untyped data
import * as zod from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

/** The key of every message of the window bridge, which keeps them apart from the extension's own. */
export const WINDOW_MESSAGE = "vscodeSvelteWindow";

/** Every call a page can make, named after VS Code's API; the closed set an allowance picks from. */
export const WINDOW_METHOD = {
  SHOW_QUICK_PICK: "window.showQuickPick",
  SHOW_INPUT_BOX: "window.showInputBox",
  SHOW_INFORMATION_MESSAGE: "window.showInformationMessage",
  SHOW_WARNING_MESSAGE: "window.showWarningMessage",
  SHOW_ERROR_MESSAGE: "window.showErrorMessage",
  SHOW_OPEN_DIALOG: "window.showOpenDialog",
  SHOW_SAVE_DIALOG: "window.showSaveDialog",
  WITH_PROGRESS: "window.withProgress",
  READ_CLIPBOARD: "env.clipboard.readText",
  WRITE_CLIPBOARD: "env.clipboard.writeText",
  OPEN_EXTERNAL: "env.openExternal",
  EXECUTE_COMMAND: "commands.executeCommand"
} as const;

/** One of {@link WINDOW_METHOD}'s names. */
export type WindowMethod = (typeof WINDOW_METHOD)[keyof typeof WINDOW_METHOD];

/** Where `withProgress` shows, with the values of VS Code's `ProgressLocation`. */
export const ProgressLocation = {
  SourceControl: 1,
  Window: 10,
  Notification: 15
} as const;

/** The kind of a quick pick item, with the values of VS Code's `QuickPickItemKind`. */
export const QuickPickItemKind = {
  Separator: -1,
  Default: 0
} as const;

const optionalText = zod.optional(zod.string());
const optionalFlag = zod.optional(zod.boolean());

const quickPickItemSchema = zod.object({
  label: zod.string(),
  kind: zod.optional(zod.literal([QuickPickItemKind.Separator, QuickPickItemKind.Default])),
  description: optionalText,
  detail: optionalText,
  picked: optionalFlag,
  alwaysShow: optionalFlag
});

const quickPickOptionsSchema = zod.object({
  title: optionalText,
  placeHolder: optionalText,
  canPickMany: optionalFlag,
  ignoreFocusOut: optionalFlag,
  matchOnDescription: optionalFlag,
  matchOnDetail: optionalFlag
});

const inputBoxOptionsSchema = zod.object({
  title: optionalText,
  value: optionalText,
  valueSelection: zod.optional(zod.tuple([zod.int(), zod.int()])),
  prompt: optionalText,
  placeHolder: optionalText,
  password: optionalFlag,
  ignoreFocusOut: optionalFlag
});

const messageArgumentsSchema = zod.object({
  message: zod.string(),
  options: zod.object({
    modal: optionalFlag,
    detail: optionalText
  }),
  items: zod.array(
    zod.object({
      title: zod.string(),
      isCloseAffordance: optionalFlag
    })
  )
});

const filtersSchema = zod.optional(zod.record(zod.string(), zod.array(zod.string())));

const openDialogOptionsSchema = zod.object({
  defaultUri: optionalText,
  openLabel: optionalText,
  canSelectFiles: optionalFlag,
  canSelectFolders: optionalFlag,
  canSelectMany: optionalFlag,
  filters: filtersSchema,
  title: optionalText
});

const saveDialogOptionsSchema = zod.object({
  defaultUri: optionalText,
  saveLabel: optionalText,
  filters: filtersSchema,
  title: optionalText
});

const progressOptionsSchema = zod.object({
  location: zod.union([
    zod.literal([ProgressLocation.SourceControl, ProgressLocation.Window, ProgressLocation.Notification]),
    zod.object({ viewId: zod.string() })
  ]),
  title: optionalText,
  cancellable: optionalFlag
});

function callOf<Method extends WindowMethod, Arguments extends zod.ZodMiniType>({
  method,
  args
}: {
  method: Method;
  args: Arguments;
}) {
  return zod.object({
    method: zod.literal(method),
    args
  });
}

const callSchema = zod.discriminatedUnion("method", [
  callOf({
    method: WINDOW_METHOD.SHOW_QUICK_PICK,
    args: zod.object({
      items: zod.array(quickPickItemSchema),
      options: quickPickOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_INPUT_BOX,
    args: zod.object({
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
    args: zod.object({
      options: openDialogOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.SHOW_SAVE_DIALOG,
    args: zod.object({
      options: saveDialogOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.WITH_PROGRESS,
    args: zod.object({
      options: progressOptionsSchema
    })
  }),
  callOf({
    method: WINDOW_METHOD.READ_CLIPBOARD,
    args: zod.object({})
  }),
  callOf({
    method: WINDOW_METHOD.WRITE_CLIPBOARD,
    args: zod.object({
      value: zod.string()
    })
  }),
  callOf({
    method: WINDOW_METHOD.OPEN_EXTERNAL,
    args: zod.object({
      target: zod.string()
    })
  }),
  callOf({
    method: WINDOW_METHOD.EXECUTE_COMMAND,
    args: zod.object({
      command: zod.string(),
      rest: zod.array(zod.unknown())
    })
  })
]);

/** A call with its method's arguments. */
export type WindowCall = zod.infer<typeof callSchema>;

/** The kinds of message a page sends the bridge. */
export const PAGE_KIND = {
  CALL: "call",
  PROGRESS_REPORT: "progressReport",
  PROGRESS_END: "progressEnd"
} as const;

/** The kinds of message the bridge sends a page. */
export const HOST_KIND = {
  RESULT: "result",
  FAILURE: "failure",
  PROGRESS_STARTED: "progressStarted",
  PROGRESS_CANCELLED: "progressCancelled"
} as const;

/** Which call of which page load a message is about. */
const address = {
  session: zod.string(),
  id: zod.int()
};

const pageMessageSchema = zod.discriminatedUnion("kind", [
  zod.object({
    ...address,
    kind: zod.literal(PAGE_KIND.CALL),
    call: callSchema
  }),
  zod.object({
    ...address,
    kind: zod.literal(PAGE_KIND.PROGRESS_REPORT),
    message: optionalText,
    increment: zod.optional(zod.number())
  }),
  zod.object({
    ...address,
    kind: zod.literal(PAGE_KIND.PROGRESS_END)
  })
]);

const hostMessageSchema = zod.discriminatedUnion("kind", [
  zod.object({
    ...address,
    kind: zod.literal(HOST_KIND.RESULT),
    value: zod.optional(zod.unknown())
  }),
  zod.object({
    ...address,
    kind: zod.literal(HOST_KIND.FAILURE),
    error: zod.string()
  }),
  zod.object({
    ...address,
    kind: zod.literal([HOST_KIND.PROGRESS_STARTED, HOST_KIND.PROGRESS_CANCELLED])
  })
]);

/** A message a page sends the bridge, inside its envelope. */
export type WindowPageMessage = zod.infer<typeof pageMessageSchema>;

/** A message the bridge sends a page, inside its envelope. */
export type WindowHostMessage = zod.infer<typeof hostMessageSchema>;

/** Whether a message is the bridge's, valid or not, so it never reaches the extension's own listener. */
export const isWindowEnvelope = createGuard(zod.object({ [WINDOW_MESSAGE]: zod.object({}) }));

/** Guards what the host receives. */
export const isPageEnvelope = createGuard(zod.object({ [WINDOW_MESSAGE]: pageMessageSchema }));

/** Guards what the page receives. */
export const isHostEnvelope = createGuard(zod.object({ [WINDOW_MESSAGE]: hostMessageSchema }));

/** Reads which call an invalid message was about, so the page's promise can still be rejected. */
export const isAddressedEnvelope = createGuard(zod.object({ [WINDOW_MESSAGE]: zod.object(address) }));
