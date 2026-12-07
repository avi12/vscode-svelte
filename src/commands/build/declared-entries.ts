// What the entrypoints' default exports declare of the manifest, read as plain data: a mistyped declaration stops the
// build rather than losing its contribution
import * as z from "zod";

import { Menu } from "#entrypoint/declared/menus.ts";
import { ViewContainerLocation, ViewVisibility } from "#entrypoint/declared/views.ts";
import { EntrypointKind, TYPESCRIPT_PLUGIN_KIND } from "#entrypoint/kinds.ts";
import { menuIdentity } from "#shared/manifest/declared.ts";
import type { Declarations } from "#shared/manifest/declared.ts";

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
const kindSchema = z.object({ kind: z.string() });
const commandSchema = z.object({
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
const settingsSchema = z.object({
  kind: z.literal(EntrypointKind.SETTINGS),
  section: z.string(),
  shape: z.record(z.string(), z.custom<z.ZodType>())
});
const viewProviderSchema = z.object({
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
const viewContainerSchema = z.object({
  kind: z.literal(EntrypointKind.VIEW_CONTAINER),
  id: z.string(),
  title: z.string(),
  icon: z.string(),
  location: z.enum(ViewContainerLocation)
});

const typeScriptPluginSchema = z.object({
  kind: z.literal(TYPESCRIPT_PLUGIN_KIND),
  /** The entry file's name, which the build adds. */
  name: z.string(),
  languages: z.array(z.string()).optional(),
  enableForWorkspaceTypeScriptVersions: z.boolean().optional(),
  configNamespace: z.string().optional()
});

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
  return {
    commands,
    keybindings: declared.flatMap(entry => entry.keybindings),
    settings: Object.fromEntries(settings),
    views: grouped(views),
    viewsContainers: grouped(viewsContainers),
    menus: grouped(menus),
    typescriptServerPlugins: definitions.flatMap(typeScriptPluginDeclarations)
  } satisfies Declarations;
}
