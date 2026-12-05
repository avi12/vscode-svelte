// What entrypoints declare of the manifest, written into `package.json` beside the hand-written contributions. The
// manifest records what was written, so a declaration that is gone takes its contribution with it
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import type { CommandIcon, Keybinding, MenuPlacement } from "#entrypoint/define.ts";

import { MANIFEST_FILE } from "./manifest.ts";

/** The manifest's key for what was written from the entrypoints. */
const RECORD_KEY = "vscodeSvelte";

const namedSchema = z.looseObject({ command: z.string() });
/** Lists of entries by where they go, as `views`, `viewsContainers` and `menus` hold them. */
const placedSchema = z.record(z.string(), z.array(z.looseObject({})));
const configurationSchema = z.looseObject({ properties: z.record(z.string(), z.unknown()).default({}) });
const recordSchema = z
  .looseObject({
    commands: z.array(z.string()).default([]),
    commandIcons: z.array(z.string()).default([]),
    keybindings: z.array(z.string()).default([]),
    settings: z.array(z.string()).default([]),
    views: z.array(z.string()).default([]),
    viewsContainers: z.array(z.string()).default([]),
    menus: z.array(z.string()).default([]),
    typescriptServerPlugins: z.array(z.string()).default([])
  })
  .prefault({});
const manifestSchema = z.looseObject({
  displayName: z.string().optional(),
  name: z.string().optional(),
  contributes: z
    .looseObject({
      commands: z.array(namedSchema).optional(),
      keybindings: z.array(namedSchema).optional(),
      views: placedSchema.optional(),
      viewsContainers: placedSchema.optional(),
      menus: placedSchema.optional(),
      typescriptServerPlugins: z.array(z.looseObject({ name: z.string() })).optional(),
      configuration: z.union([configurationSchema, z.array(configurationSchema)]).optional()
    })
    .optional(),
  [RECORD_KEY]: recordSchema
});

/** What the entrypoints declare. */
export interface Declarations {
  commands: {
    command: string;
    title: string;
    category?: string;
    icon?: CommandIcon;
  }[];
  keybindings: ({ command: string } & Keybinding)[];
  /** By the setting's full name, its JSON schema. */
  settings: Record<string, unknown>;
  /** By container, its views. */
  views: Record<
    string,
    ({
      id: string;
      name: string;
    } & Record<string, unknown>)[]
  >;
  /** By location, its containers. */
  viewsContainers: Record<
    string,
    {
      id: string;
      title: string;
      icon: string;
    }[]
  >;
  /** By menu, the commands placed in it. */
  menus: Record<string, ({ command: string } & MenuPlacement)[]>;
  typescriptServerPlugins?: TypeScriptServerPlugin[];
}

/** One `contributes.typescriptServerPlugins` entry. */
export interface TypeScriptServerPlugin {
  name: string;
  languages?: readonly string[];
  enableForWorkspaceTypeScriptVersions?: boolean;
  configNamespace?: string;
}

/** One entry under the name of where it goes. */
interface Placed {
  place: string;
  entry: object;
}

/** Tells one entry under a place from another. */
type Identity = (placed: Placed) => string;

/** A view or a view container is its `id`, wherever it goes. */
function idIdentity({ entry }: Placed) {
  return String(Object(entry).id);
}

/** What tells one menu entry from another, which may be hand-written. */
export function menuIdentity({ place, entry }: Placed) {
  const { command, when, group } = Object(entry);
  return [place, command, when ?? "", group ?? ""].join(" | ");
}

/** What tells one shortcut of a command from another, which may be hand-written. */
function keybindingIdentity(entry: object) {
  const { command, key, mac, when } = Object(entry);
  return [command, key, mac, when].filter(value => value !== undefined).join(" | ");
}

/**
 * The commands with `declared` in place of what was written before. A command keeps its hand-written fields, such as
 * `icon` and `enablement`; one that is no longer declared leaves.
 */
function mergedCommands({
  current,
  written,
  writtenIcons,
  declared
}: {
  current: readonly z.infer<typeof namedSchema>[];
  written: readonly string[];
  writtenIcons: readonly string[];
  declared: Declarations["commands"];
}) {
  const entries = declared.map(entry => {
    const previous: Record<string, unknown> = { ...current.find(({ command }) => command === entry.command) };
    if (written.includes(entry.command)) {
      delete previous["title"];
      delete previous["category"];
    }

    if (writtenIcons.includes(entry.command)) {
      delete previous["icon"];
    }

    return {
      ...previous,
      ...entry
    };
  });
  const taken = new Set([...written, ...declared.map(({ command }) => command)]);
  return [...current.filter(({ command }) => !taken.has(command)), ...entries];
}

/** The shortcuts with `declared` in place of what was written before, beside every other hand-written one. */
function mergedKeybindings({
  current,
  written,
  declared
}: {
  current: readonly object[];
  written: readonly string[];
  declared: Declarations["keybindings"];
}) {
  const taken = new Set([...written, ...declared.map(keybindingIdentity)]);
  return [...current.filter(entry => !taken.has(keybindingIdentity(entry))), ...declared];
}

/** Puts `declared` into `contributes` in place of the plugins written before; without any, the key leaves. */
function writePlugins({
  contributes,
  current = [],
  written,
  declared = []
}: {
  contributes: Record<string, unknown>;
  current: readonly { name: string }[] | undefined;
  written: readonly string[];
  declared: Declarations["typescriptServerPlugins"] | undefined;
}) {
  const taken = new Set([...written, ...declared.map(({ name }) => name)]);
  const plugins = [...current.filter(({ name }) => !taken.has(name)), ...declared];
  if (plugins.length > 0) {
    contributes["typescriptServerPlugins"] = plugins;
    return;
  }

  delete contributes["typescriptServerPlugins"];
}

/** What was declared of each place, as the record names it. */
function placedNames({ lists, identity }: { lists: Record<string, readonly object[]>; identity: Identity }) {
  return Object.entries(lists).flatMap(([place, entries]) =>
    entries.map(entry =>
      identity({
        place,
        entry
      })
    )
  );
}

/** Each place's entries with `declared` in place of what was written before; `undefined` when none is left. */
function mergedPlaced({
  current = {},
  written,
  declared,
  identity
}: {
  current: Record<string, readonly object[]> | undefined;
  written: readonly string[];
  declared: Record<string, readonly object[]>;
  identity: Identity;
}) {
  const taken = new Set([
    ...written,
    ...placedNames({
      lists: declared,
      identity
    })
  ]);
  const places = [...new Set([...Object.keys(current), ...Object.keys(declared)])];
  const merged = places
    .map(place => {
      const kept = (current[place] ?? []).filter(
        entry =>
          !taken.has(
            identity({
              place,
              entry
            })
          )
      );
      return [place, [...kept, ...(declared[place] ?? [])]] as const;
    })
    .filter(([, entries]) => entries.length > 0);
  return merged.length > 0 ? Object.fromEntries(merged) : undefined;
}

/** The manifest with `declared` in place of what was written before; `null` when there is and was nothing. */
export function withDeclarations({ source, declared }: { source: unknown; declared: Declarations }) {
  const manifest = manifestSchema.parse(source);
  const written = manifest[RECORD_KEY];
  const record = {
    commands: declared.commands.map(({ command }) => command),
    commandIcons: declared.commands.filter(({ icon }) => icon !== undefined).map(({ command }) => command),
    keybindings: declared.keybindings.map(keybindingIdentity),
    settings: Object.keys(declared.settings),
    views: placedNames({
      lists: declared.views,
      identity: idIdentity
    }),
    viewsContainers: placedNames({
      lists: declared.viewsContainers,
      identity: idIdentity
    }),
    menus: placedNames({
      lists: declared.menus,
      identity: menuIdentity
    }),
    typescriptServerPlugins: (declared.typescriptServerPlugins ?? []).map(({ name }) => name)
  };
  const isUnused = Object.entries(record).every(
    ([key, names]) => names.length === 0 && z.array(z.unknown()).parse(written[key]).length === 0
  );
  if (isUnused) {
    return null;
  }

  const contributes: Record<string, unknown> = { ...manifest.contributes };
  const commands = mergedCommands({
    current: manifest.contributes?.commands ?? [],
    written: written.commands,
    writtenIcons: written.commandIcons,
    declared: declared.commands
  });
  const keybindings = mergedKeybindings({
    current: manifest.contributes?.keybindings ?? [],
    written: written.keybindings,
    declared: declared.keybindings
  });
  contributes["commands"] = commands.length > 0 ? commands : undefined;
  contributes["keybindings"] = keybindings.length > 0 ? keybindings : undefined;
  contributes["views"] = mergedPlaced({
    current: manifest.contributes?.views,
    written: written.views,
    declared: declared.views,
    identity: idIdentity
  });
  contributes["viewsContainers"] = mergedPlaced({
    current: manifest.contributes?.viewsContainers,
    written: written.viewsContainers,
    declared: declared.viewsContainers,
    identity: idIdentity
  });
  contributes["menus"] = mergedPlaced({
    current: manifest.contributes?.menus,
    written: written.menus,
    declared: declared.menus,
    identity: menuIdentity
  });

  writePlugins({
    contributes,
    current: manifest.contributes?.typescriptServerPlugins,
    written: written.typescriptServerPlugins,
    declared: declared.typescriptServerPlugins
  });

  const current = manifest.contributes?.configuration;
  const blocks = [current ?? []].flat();
  const stale = new Set([...written.settings, ...record.settings]);
  const kept = blocks.map(block => ({
    ...block,
    properties: Object.fromEntries(Object.entries(block.properties).filter(([name]) => !stale.has(name)))
  }));
  const [
    first = {
      title: manifest.displayName ?? manifest.name,
      properties: {}
    },
    ...others
  ] = kept;
  const all = [
    {
      ...first,
      properties: {
        ...first.properties,
        ...declared.settings
      }
    },
    ...others
  ].filter(({ properties }) => Object.keys(properties).length > 0);
  const [only] = all;
  const isList = all.length > 1 || Array.isArray(current);
  contributes["configuration"] = isList ? all : only;

  return {
    ...Object(source),
    contributes,
    [RECORD_KEY]: record
  };
}

/** `manifest` as text, indented and ended as `text` is. */
function asWrittenLike({ manifest, text }: { manifest: unknown; text: string }) {
  const [, indent = "  "] = /\n([ \t]+)"/u.exec(text) ?? [];
  const next = `${JSON.stringify(manifest, null, indent)}\n`;
  return text.includes("\r\n") ? next.replaceAll("\n", "\r\n") : next;
}

/**
 * Writes `declared` into the manifest in `root`, only when that changes it. The file is swapped in whole, and left
 * for the next change when someone else wrote it meanwhile.
 */
export function writeDeclarations({ root, declared }: { root: string; declared: Declarations }) {
  const file = path.join(root, MANIFEST_FILE);
  const text = readFileSync(file, "utf8");
  const manifest = withDeclarations({
    source: JSON.parse(text),
    declared
  });
  if (manifest === null) {
    return;
  }

  const next = asWrittenLike({
    manifest,
    text
  });
  if (next === text) {
    return;
  }

  const partial = `${file}.${process.pid}`;
  writeFileSync(partial, next);

  if (readFileSync(file, "utf8") === text) {
    renameSync(partial, file);
  } else {
    rmSync(partial);
  }
}
