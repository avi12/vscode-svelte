// The shapes of what the entrypoints declare of the manifest, which `vscode-dev build manifest` reads
import type { CommandIcon, Keybinding, MenuPlacement } from "#entrypoint/define.ts";
import type { TypeScriptPlugin } from "#entrypoint/typescript-plugin.ts";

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
