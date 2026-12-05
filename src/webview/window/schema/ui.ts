// The shapes of the arguments VS Code's native UI takes from a page
import * as z from "zod/mini";

import { ProgressLocation, QuickPickItemKind } from "./names.ts";

export const optionalText = z.optional(z.string());
export const optionalFlag = z.optional(z.boolean());

export const quickPickItemSchema = z.object({
  label: z.string(),
  kind: z.optional(z.literal([QuickPickItemKind.Separator, QuickPickItemKind.Default])),
  description: optionalText,
  detail: optionalText,
  /** A codicon's name, shown before the label. */
  iconId: optionalText,
  picked: optionalFlag,
  alwaysShow: optionalFlag
});

export const quickPickOptionsSchema = z.object({
  title: optionalText,
  placeHolder: optionalText,
  canPickMany: optionalFlag,
  ignoreFocusOut: optionalFlag,
  matchOnDescription: optionalFlag,
  matchOnDetail: optionalFlag
});

export const inputBoxOptionsSchema = z.object({
  title: optionalText,
  value: optionalText,
  valueSelection: z.optional(z.tuple([z.int(), z.int()])),
  prompt: optionalText,
  placeHolder: optionalText,
  password: optionalFlag,
  ignoreFocusOut: optionalFlag
});

export const messageArgumentsSchema = z.object({
  message: z.string(),
  options: z.object({
    modal: optionalFlag,
    detail: optionalText
  }),
  items: z.array(
    z.object({
      title: z.string(),
      isCloseAffordance: optionalFlag
    })
  )
});

const filtersSchema = z.optional(z.record(z.string(), z.array(z.string())));

export const openDialogOptionsSchema = z.object({
  defaultUri: optionalText,
  openLabel: optionalText,
  canSelectFiles: optionalFlag,
  canSelectFolders: optionalFlag,
  canSelectMany: optionalFlag,
  filters: filtersSchema,
  title: optionalText
});

export const saveDialogOptionsSchema = z.object({
  defaultUri: optionalText,
  saveLabel: optionalText,
  filters: filtersSchema,
  title: optionalText
});

export const progressOptionsSchema = z.object({
  location: z.union([
    z.literal([ProgressLocation.SourceControl, ProgressLocation.Window, ProgressLocation.Notification]),
    z.object({ viewId: z.string() })
  ]),
  title: optionalText,
  cancellable: optionalFlag
});
