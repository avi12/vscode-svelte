// What the entrypoints' default exports declare of the manifest, read as plain data: a mistyped declaration stops the
// build rather than losing its contribution
import * as z from "zod";

import { EntrypointKind, TYPESCRIPT_PLUGIN_KIND } from "#entrypoint/kinds.ts";
import { menuIdentity } from "#shared/manifest/merge.ts";
import type { Declarations } from "#shared/manifest/model.ts";

import {
  commandSchema,
  customEditorSchema,
  kindSchema,
  notebookSchema,
  settingsSchema,
  typeScriptPluginSchema,
  viewContainerSchema,
  viewProviderSchema
} from "./schemas.ts";

/** The kinds VS Code activates for only when the manifest says so, with the event and the field that names it. */
const ACTIVATIONS: readonly {
  kind: string;
  event: string;
  field?: string;
}[] = [
  {
    kind: EntrypointKind.WEBVIEW_PANEL_SERIALIZER,
    event: "onWebviewPanel",
    field: "viewType"
  },
  {
    kind: EntrypointKind.URI_HANDLER,
    event: "onUri"
  },
  {
    kind: EntrypointKind.FILE_SYSTEM_PROVIDER,
    event: "onFileSystem",
    field: "scheme"
  },
  {
    kind: EntrypointKind.TERMINAL_PROFILE_PROVIDER,
    event: "onTerminalProfile",
    field: "id"
  }
];

/** A list of entries, each under the name of where it goes. */
type Placed<Entry> = {
  place: string;
  entry: Entry;
}[];

/** The manifest's JSON schema of one setting. */
function settingSchema({ name, schema }: { name: string; schema: z.ZodType }) {
  const json = z.toJSONSchema(schema, { io: "input" });
  delete json.$schema;

  if (json.default === undefined) {
    throw new Error(`The setting ${name} needs a default`);
  }

  return json;
}

/** Whether `definition` is of one of `kinds`. */
function ofKind({ definition, kinds }: { definition: unknown; kinds: readonly string[] }) {
  const kind = kindSchema.safeParse(definition).data?.kind;
  return kind !== undefined && kinds.includes(kind);
}

/** A command's palette entry, shortcut and menu placements, where it declares them. */
function commandDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [EntrypointKind.COMMAND]
    })
  ) {
    return [];
  }

  const { command, title, category, icon, keybinding, menus = {} } = commandSchema.parse(definition);
  if (title === undefined && icon !== undefined) {
    throw new Error(`The command ${command} declares an icon without a title`);
  }

  const entry =
    title === undefined
      ? undefined
      : {
          command,
          title,
          ...(category === undefined ? {} : { category }),
          ...(icon === undefined ? {} : { icon })
        };
  const keys = typeof keybinding === "string" ? { key: keybinding } : keybinding;
  const shortcut =
    keys === undefined
      ? undefined
      : {
          command,
          ...keys
        };
  const placed = Object.entries(menus).flatMap(([place, placements]) =>
    [placements].flat().map(placement => ({
      place,
      entry: {
        command,
        ...placement
      }
    }))
  );
  return [
    {
      commands: entry === undefined ? [] : [entry],
      keybindings: shortcut === undefined ? [] : [shortcut],
      menus: placed
    }
  ];
}

/** The settings a definition declares, by full name. */
function settingDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [EntrypointKind.SETTINGS]
    })
  ) {
    return [];
  }

  const { section, shape } = settingsSchema.parse(definition);
  return Object.entries(shape).map(([name, schema]) => {
    const key = `${section}.${name}`;
    return [
      key,
      settingSchema({
        name: key,
        schema
      })
    ] as const;
  });
}

/** A provider's view, under its container; a webview view says so. */
function viewDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [EntrypointKind.TREE_DATA_PROVIDER, EntrypointKind.WEBVIEW_VIEW_PROVIDER]
    })
  ) {
    return [];
  }

  const { kind, viewId, view } = viewProviderSchema.parse(definition);
  if (view === undefined) {
    return [];
  }

  const { container, name, ...rest } = view;
  return [
    {
      place: container,
      entry: {
        id: viewId,
        name,
        ...(kind === EntrypointKind.WEBVIEW_VIEW_PROVIDER ? { type: "webview" } : {}),
        ...rest
      }
    }
  ];
}

/** A custom editor's contribution, where its entrypoint declares one. */
function customEditorDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [EntrypointKind.CUSTOM_EDITOR_PROVIDER]
    })
  ) {
    return [];
  }

  const { viewType, editor } = customEditorSchema.parse(definition);
  return editor === undefined
    ? []
    : [
        {
          viewType,
          ...editor
        }
      ];
}

/** A notebook type's contribution, where its serializer declares one. */
function notebookDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [EntrypointKind.NOTEBOOK_SERIALIZER]
    })
  ) {
    return [];
  }

  const { notebookType, notebook } = notebookSchema.parse(definition);
  return notebook === undefined
    ? []
    : [
        {
          type: notebookType,
          ...notebook
        }
      ];
}

/** The activation events of what VS Code does not generate one for. */
function activationDeclarations(definition: unknown) {
  return ACTIVATIONS.filter(({ kind }) =>
    ofKind({
      definition,
      kinds: [kind]
    })
  ).map(({ event, field }) => (field === undefined ? event : `${event}:${String(Object(definition)[field])}`));
}

/** A TypeScript server plugin's contribution. */
function typeScriptPluginDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [TYPESCRIPT_PLUGIN_KIND]
    })
  ) {
    return [];
  }

  const { name, languages, enableForWorkspaceTypeScriptVersions, configNamespace } =
    typeScriptPluginSchema.parse(definition);
  return [
    {
      name,
      ...(languages === undefined ? {} : { languages }),
      ...(enableForWorkspaceTypeScriptVersions === undefined ? {} : { enableForWorkspaceTypeScriptVersions }),
      ...(configNamespace === undefined ? {} : { configNamespace })
    }
  ];
}

/** A view container, under its location. */
function viewContainerDeclarations(definition: unknown) {
  if (
    !ofKind({
      definition,
      kinds: [EntrypointKind.VIEW_CONTAINER]
    })
  ) {
    return [];
  }

  const { location, id, title, icon } = viewContainerSchema.parse(definition);
  return [
    {
      place: location,
      entry: {
        id,
        title,
        icon
      }
    }
  ];
}

function assertUnique({ what, names }: { what: string; names: readonly string[] }) {
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) {
    throw new Error(`Two entrypoints declare the ${what} ${repeated}`);
  }
}

/** The entries by where they go. */
function grouped<Entry>(placed: Placed<Entry>) {
  const groups: Record<string, Entry[]> = {};
  for (const { place, entry } of placed) {
    groups[place] = [...(groups[place] ?? []), entry];
  }

  return groups;
}

/** The declarations among the entrypoints' default exports. */
export function declarationsOf(definitions: readonly unknown[]) {
  const declared = definitions.flatMap(commandDeclarations);
  const commands = declared.flatMap(entry => entry.commands);
  const menus = declared.flatMap(entry => entry.menus);
  const settings = definitions.flatMap(settingDeclarations);
  const views = definitions.flatMap(viewDeclarations);
  const viewsContainers = definitions.flatMap(viewContainerDeclarations);
  assertUnique({
    what: "command",
    names: commands.map(({ command }) => command)
  });
  assertUnique({
    what: "setting",
    names: settings.map(([name]) => name)
  });
  assertUnique({
    what: "view",
    names: views.map(({ entry }) => entry.id)
  });
  assertUnique({
    what: "view container",
    names: viewsContainers.map(({ entry }) => entry.id)
  });
  assertUnique({
    what: "menu entry",
    names: menus.map(menuIdentity)
  });
  const customEditors = definitions.flatMap(customEditorDeclarations);
  const notebooks = definitions.flatMap(notebookDeclarations);
  assertUnique({
    what: "custom editor",
    names: customEditors.map(({ viewType }) => viewType)
  });
  assertUnique({
    what: "notebook type",
    names: notebooks.map(({ type }) => type)
  });
  return {
    commands,
    customEditors,
    notebooks,
    activationEvents: [...new Set(definitions.flatMap(activationDeclarations))],
    keybindings: declared.flatMap(entry => entry.keybindings),
    settings: Object.fromEntries(settings),
    views: grouped(views),
    viewsContainers: grouped(viewsContainers),
    menus: grouped(menus),
    typescriptServerPlugins: definitions.flatMap(typeScriptPluginDeclarations)
  } satisfies Declarations;
}
