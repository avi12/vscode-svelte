// What the host sends a page for each store: serializable copies, checked on arrival, never trusted
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";

const uriSchema = z.string();

export const textEditorSchema = z.object({
  uri: uriSchema,
  languageId: z.string().optional(),
  viewColumn: z.number().optional()
});
/** An editor as a page sees it. */
export type TextEditorInfo = z.infer<typeof textEditorSchema>;

/** `undefined` while no editor is active; the host sends null then. */
export const activeTextEditorSchema = textEditorSchema.nullable();
export const isActiveTextEditor = createGuard(activeTextEditorSchema);
export const isTextEditors = createGuard(z.array(textEditorSchema));

/** `ColorThemeKind`: 1 light, 2 dark, 3 high contrast, 4 high contrast light. */
export const colorThemeSchema = z.object({ kind: z.number() });
/** The colour theme as a page sees it. */
export type ColorThemeInfo = z.infer<typeof colorThemeSchema>;
export const isColorTheme = createGuard(colorThemeSchema);

export const workspaceFolderSchema = z.object({
  uri: uriSchema,
  name: z.string(),
  index: z.number()
});
/** A workspace folder as a page sees it. */
export type WorkspaceFolderInfo = z.infer<typeof workspaceFolderSchema>;
/** `workspace.workspaceFolders` is undefined without an open folder; the host sends null then. */
export const isWorkspaceFolders = createGuard(z.array(workspaceFolderSchema).nullable());

/** A snapshot of `getConfiguration(section)`: the section's own keys and values. */
export const isConfigurationSnapshot = createGuard(z.record(z.string(), z.unknown()));

export const diagnosticSchema = z.object({
  message: z.string(),
  severity: z.number(),
  source: z.string().optional(),
  range: z.unknown().optional()
});
/** A problem as a page sees it. */
export type DiagnosticInfo = z.infer<typeof diagnosticSchema>;
export const isDiagnostics = createGuard(z.array(diagnosticSchema));

/** An auth session without its `accessToken`: a page never holds a secret. */
export const sessionSchema = z.object({
  id: z.string(),
  accountLabel: z.string(),
  scopes: z.array(z.string())
});
/** An auth session as a page sees it. */
export type SessionInfo = z.infer<typeof sessionSchema>;
/** `getSession` answers undefined without a session; the host sends null then. */
export const isSession = createGuard(sessionSchema.nullable());
