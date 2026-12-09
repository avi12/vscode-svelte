// The shapes of what a page asks about the workspace and its editors, and of what the host answers
import * as z from "zod/mini";

import { ColorThemeKind, ConfigurationTarget, FileChangeType, UIKind, WINDOW_EVENT } from "./names.ts";
import { optionalFlag, optionalText } from "./ui.ts";

/**
 * Whether `path` stays inside the folder it is relative to, on every file system: `/` separated names, none empty,
 * none ending in a dot or a space (which covers `.` and `..`, and what Windows trims to them), and no `\`, `:` or NUL.
 * The empty path is the folder itself.
 */
function isConfinedPath(path: string) {
  return path === "" || path.split("/").every(name => name !== "" && !/[\\:\0]|[. ]$/u.test(name));
}

const pathSchema = z.string().check(z.refine(isConfinedPath));

/** A setting's full id, such as `editor.fontSize`. */
export const settingSchema = z.string().check(z.regex(/^[^.]+(?:\.[^.]+)*$/u));

/** A place in a workspace folder; `folder` is its name, the first folder when omitted. */
export const fileTargetSchema = z.object({
  path: pathSchema,
  folder: optionalText
});

/** A folder to remove with what is in it, or one file; the workspace folder itself is never removable. */
export const deleteSchema = z.object({
  ...fileTargetSchema.shape,
  recursive: z.optional(z.boolean())
});

/** A move or copy inside one workspace folder: `path` to `to`, which must be free unless `overwrite`. */
export const transferSchema = z.object({
  ...fileTargetSchema.shape,
  to: pathSchema,
  overwrite: z.optional(z.boolean())
});

/** A request the host sends for a page whose own `fetch` CORS stops; the body crosses as base64. */
export const relayFetchSchema = z.object({
  url: z.url(),
  method: z.string(),
  headers: z.array(z.tuple([z.string(), z.string()])),
  body: z.optional(z.string())
});

/** What the host answers of it, the body again as base64. */
export const relayedResponseSchema = z.object({
  status: z.int(),
  statusText: z.string(),
  headers: z.array(z.tuple([z.string(), z.string()])),
  body: z.string()
});

const countSchema = z.int().check(z.gte(0));

const positionSchema = z.object({
  line: countSchema,
  character: countSchema
});

const rangeSchema = z.object({
  start: positionSchema,
  end: positionSchema
});

export const showTextDocumentSchema = z.object({
  ...fileTargetSchema.shape,
  selection: z.optional(rangeSchema),
  preview: optionalFlag
});

/** What a page learns of the active text editor. */
export const textEditorSchema = z.object({
  uri: z.string(),
  languageId: z.string(),
  selection: rangeSchema,
  selectedText: z.string()
});

export const colorThemeSchema = z.object({
  kind: z.literal(Object.values(ColorThemeKind))
});

/** The watched settings a configuration change affects. */
export const configurationChangeSchema = z.object({
  affected: z.array(z.string())
});

/** What a page learns of a file: no URI, which would name the absolute path. */
export const fileStatSchema = z.object({
  type: z.int(),
  size: countSchema,
  ctime: z.number(),
  mtime: z.number()
});

/** A file's new text, written as UTF-8. */
export const writeFileSchema = z.object({
  ...fileTargetSchema.shape,
  content: z.string()
});

export const updateConfigurationSchema = z.object({
  setting: settingSchema,
  /** `undefined` removes the setting. */
  value: z.optional(z.unknown()),
  target: z.optional(z.literal(Object.values(ConfigurationTarget)))
});

export const workspaceFolderPickSchema = z.object({
  placeHolder: optionalText,
  ignoreFocusOut: optionalFlag
});

/** A workspace folder as a page sees it: no URI, which would name the absolute path. */
export const workspaceFolderSchema = z.object({
  name: z.string(),
  index: countSchema
});

export const uiKindSchema = z.literal(Object.values(UIKind));

/** A change below a watched path, with the path relative to its workspace folder. */
export const fileChangeSchema = z.object({
  type: z.literal(Object.values(FileChangeType)),
  path: z.string()
});

export const directoryEntriesSchema = z.array(z.tuple([z.string(), z.int()]));

export const subscriptionSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal(WINDOW_EVENT.CHANGE_CONFIGURATION),
    settings: z.array(settingSchema).check(z.minLength(1))
  }),
  z.object({
    ...fileTargetSchema.shape,
    event: z.literal(WINDOW_EVENT.WATCH_FILES)
  }),
  z.object({
    event: z.literal([WINDOW_EVENT.CHANGE_ACTIVE_TEXT_EDITOR, WINDOW_EVENT.CHANGE_ACTIVE_COLOR_THEME])
  })
]);

/** An event a page subscribes to, with what it watches. */
export type WindowSubscription = z.infer<typeof subscriptionSchema>;

/** A position in a document, counted from zero. */
export type Position = z.infer<typeof positionSchema>;

/** A stretch of a document. */
export type Range = z.infer<typeof rangeSchema>;

/** The active text editor as a page sees it: a snapshot, not a handle. */
export type TextEditor = z.infer<typeof textEditorSchema>;

/** VS Code's `ColorTheme`. */
export type ColorTheme = z.infer<typeof colorThemeSchema>;

/** The watched settings a change affects. */
export type ConfigurationChange = z.infer<typeof configurationChangeSchema>;

/** What a page learns of a file. */
export type FileStat = z.infer<typeof fileStatSchema>;

/** A workspace folder, by name and place. */
export type WorkspaceFolder = z.infer<typeof workspaceFolderSchema>;

/** A change of a watched file. */
export type FileChange = z.infer<typeof fileChangeSchema>;
