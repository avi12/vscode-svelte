// The shapes of what a page asks about the workspace and its editors, and of what the host answers
import * as z from "zod/mini";

import { ColorThemeKind, WINDOW_EVENT } from "./names.ts";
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

export const directoryEntriesSchema = z.array(z.tuple([z.string(), z.int()]));

export const subscriptionSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal(WINDOW_EVENT.CHANGE_CONFIGURATION),
    settings: z.array(settingSchema).check(z.minLength(1))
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
