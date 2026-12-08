// The declarations as entrypoints' default exports spell them
import * as z from "zod";

import { EditorPriority } from "#entrypoint/declared/editors.ts";
import { Menu } from "#entrypoint/declared/menus.ts";
import { ViewContainerLocation, ViewVisibility } from "#entrypoint/declared/views.ts";
import { EntrypointKind, TYPESCRIPT_PLUGIN_KIND } from "#entrypoint/kinds.ts";

const keybindingSchema = z.object({
  key: z.string(),
  mac: z.string().optional(),
  linux: z.string().optional(),
  win: z.string().optional(),
  when: z.string().optional()
});
const placementSchema = z.object({
  when: z.string().optional(),
  group: z.string().optional()
});
/** Tells a definition's kind, before its fields are checked. */
export const kindSchema = z.object({ kind: z.string() });
export const commandSchema = z.object({
  kind: z.literal(EntrypointKind.COMMAND),
  command: z.string(),
  title: z.string().optional(),
  category: z.string().optional(),
  icon: z
    .union([
      z.string(),
      z.object({
        light: z.string(),
        dark: z.string()
      })
    ])
    .optional(),
  keybinding: z.union([z.string(), keybindingSchema]).optional(),
  menus: z.partialRecord(z.enum(Menu), z.union([placementSchema, z.array(placementSchema)])).optional()
});
export const settingsSchema = z.object({
  kind: z.literal(EntrypointKind.SETTINGS),
  section: z.string(),
  shape: z.record(z.string(), z.custom<z.ZodType>())
});
export const viewProviderSchema = z.object({
  kind: z.enum([EntrypointKind.TREE_DATA_PROVIDER, EntrypointKind.WEBVIEW_VIEW_PROVIDER]),
  viewId: z.string(),
  view: z
    .object({
      name: z.string(),
      container: z.string(),
      icon: z.string().optional(),
      when: z.string().optional(),
      contextualTitle: z.string().optional(),
      visibility: z.enum(ViewVisibility).optional()
    })
    .optional()
});
export const viewContainerSchema = z.object({
  kind: z.literal(EntrypointKind.VIEW_CONTAINER),
  id: z.string(),
  title: z.string(),
  icon: z.string(),
  location: z.enum(ViewContainerLocation)
});

export const typeScriptPluginSchema = z.object({
  kind: z.literal(TYPESCRIPT_PLUGIN_KIND),
  /** The entry file's name, which the build adds. */
  name: z.string(),
  languages: z.array(z.string()).optional(),
  enableForWorkspaceTypeScriptVersions: z.boolean().optional(),
  configNamespace: z.string().optional()
});

const editorFields = {
  displayName: z.string(),
  selector: z.array(z.object({ filenamePattern: z.string() })),
  priority: z.enum(EditorPriority).optional()
};
export const customEditorSchema = z.object({
  kind: z.literal(EntrypointKind.CUSTOM_EDITOR_PROVIDER),
  viewType: z.string(),
  editor: z.object(editorFields).optional()
});
export const notebookSchema = z.object({
  kind: z.literal(EntrypointKind.NOTEBOOK_SERIALIZER),
  notebookType: z.string(),
  notebook: z.object(editorFields).optional()
});
