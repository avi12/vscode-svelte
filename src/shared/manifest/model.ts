// The shapes of what the entrypoints declare of the manifest, and of the manifest it is written into
import * as z from "zod";

import type { CommandIcon, Keybinding, MenuPlacement } from "#entrypoint/define.ts";
import type { TypeScriptPlugin } from "#entrypoint/typescript-plugin.ts";

/** The manifest's key for what was written from the entrypoints. */
export const RECORD_KEY = "vscodeSvelte";

export const namedSchema = z.looseObject({ command: z.string() });
/** Lists of entries by where they go, as `views`, `viewsContainers` and `menus` hold them. */
const placedSchema = z.record(z.string(), z.array(z.looseObject({})));
export const configurationSchema = z.looseObject({ properties: z.record(z.string(), z.unknown()).default({}) });
const recordSchema = z
  .looseObject({
    commands: z.array(z.string()).default([]),
    commandIcons: z.array(z.string()).default([]),
    keybindings: z.array(z.string()).default([]),
    settings: z.array(z.string()).default([]),
    views: z.array(z.string()).default([]),
    viewsContainers: z.array(z.string()).default([]),
    menus: z.array(z.string()).default([]),
    typescriptServerPlugins: z.array(z.string()).default([]),
    customEditors: z.array(z.string()).default([]),
    notebooks: z.array(z.string()).default([]),
    activationEvents: z.array(z.string()).default([])
  })
  .prefault({});
export const manifestSchema = z.looseObject({
  displayName: z.string().optional(),
  name: z.string().optional(),
  activationEvents: z.array(z.string()).optional(),
  contributes: z
    .looseObject({
      commands: z.array(namedSchema).optional(),
      keybindings: z.array(namedSchema).optional(),
      views: placedSchema.optional(),
      viewsContainers: placedSchema.optional(),
      menus: placedSchema.optional(),
      typescriptServerPlugins: z.array(z.looseObject({ name: z.string() })).optional(),
      customEditors: z.array(z.looseObject({ viewType: z.string() })).optional(),
      notebooks: z.array(z.looseObject({ type: z.string() })).optional(),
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
  customEditors?: ({ viewType: string } & Record<string, unknown>)[];
  notebooks?: ({ type: string } & Record<string, unknown>)[];
  activationEvents?: string[];
}

/** One `contributes.typescriptServerPlugins` entry. */
type TypeScriptServerPlugin = { name: string } & Pick<
  TypeScriptPlugin,
  "languages" | "enableForWorkspaceTypeScriptVersions" | "configNamespace"
>;
