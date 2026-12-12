// What the entrypoints' default exports declare of the manifest: `vscode-dev build declare` reads the definitions as
// plain data, in Rust. What stays here is what needs the definitions' own library: a setting's schema is a zod object,
// which only zod turns into the JSON schema the manifest holds
import * as z from "zod";

import { EditorPriority } from "#entrypoint/declared/editors.ts";
import { Menu } from "#entrypoint/declared/menus.ts";
import { ViewContainerLocation, ViewVisibility } from "#entrypoint/declared/views.ts";
import { EntrypointKind, TYPESCRIPT_PLUGIN_KIND } from "#entrypoint/kinds.ts";
import { titleBarDeclarationsOf } from "#entrypoint/title-bar/declare.ts";
import type { Declarations } from "#shared/manifest/model.ts";
import { runNative } from "#shared/native/native-run.ts";

/** The kinds and the closed sets of values `vscode-dev` reads the definitions by, each from its one definition. */
const VOCABULARY = {
  kinds: {
    command: EntrypointKind.COMMAND,
    settings: EntrypointKind.SETTINGS,
    treeDataProvider: EntrypointKind.TREE_DATA_PROVIDER,
    webviewViewProvider: EntrypointKind.WEBVIEW_VIEW_PROVIDER,
    viewContainer: EntrypointKind.VIEW_CONTAINER,
    customEditorProvider: EntrypointKind.CUSTOM_EDITOR_PROVIDER,
    notebookSerializer: EntrypointKind.NOTEBOOK_SERIALIZER,
    typescriptPlugin: TYPESCRIPT_PLUGIN_KIND,
    webviewPanelSerializer: EntrypointKind.WEBVIEW_PANEL_SERIALIZER,
    uriHandler: EntrypointKind.URI_HANDLER,
    fileSystemProvider: EntrypointKind.FILE_SYSTEM_PROVIDER,
    terminalProfileProvider: EntrypointKind.TERMINAL_PROFILE_PROVIDER
  },
  menus: Object.values(Menu),
  editorPriorities: Object.values(EditorPriority),
  viewVisibilities: Object.values(ViewVisibility),
  viewContainerLocations: Object.values(ViewContainerLocation)
};

/** The manifest's JSON schema of one setting. */
function settingSchema(schema: unknown) {
  const json = z.toJSONSchema(z.custom<z.ZodType>().parse(schema), { io: "input" });
  delete json.$schema;
  return json;
}

/** `definition`, with the shape of a settings definition as JSON schemas. */
function asPlainData(definition: unknown) {
  const { kind, shape } = Object(definition);
  const isSettingsShape = kind === EntrypointKind.SETTINGS && typeof shape === "object" && shape !== null;
  if (!isSettingsShape) {
    return definition;
  }

  return {
    ...Object(definition),
    shape: Object.fromEntries(Object.entries(shape).map(([name, schema]) => [name, settingSchema(schema)]))
  };
}

/**
 * The declarations among the entrypoints' default exports.
 *
 * @throws {Error} When a declaration is mistyped or declared twice, with what `vscode-dev` said.
 */
export function declarationsOf({ root, definitions }: { root: string; definitions: readonly unknown[] }) {
  return runNative({
    args: ["build", "declare"],
    root,
    request: {
      definitions: definitions.flatMap(definition => titleBarDeclarationsOf(definition) ?? [asPlainData(definition)]),
      vocabulary: VOCABULARY
    },
    schema: z.custom<Declarations>()
  });
}
