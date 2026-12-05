// A TypeScript server plugin: what a `<name>.tsplugin.ts` entry default-exports. Its types alone come from
// `typescript`; tsserver passes its own instance to `create`
import type typescript from "typescript";

import { TYPESCRIPT_PLUGIN_KIND } from "./kinds.ts";

/** What {@link TypeScriptPlugin.create} works with. */
export interface TypeScriptPluginContext {
  /** The TypeScript that runs the plugin: use this one, and import `typescript` for its types only. */
  typescript: typeof typescript;
  /** What tsserver gives a plugin, `info.languageService` undecorated and `info.config` from `configNamespace`. */
  info: typescript.server.PluginCreateInfo;
}

/** One TypeScript server plugin, named after its entry file. */
export interface TypeScriptPlugin {
  /** Languages, besides TypeScript and JavaScript, whose files the plugin also serves. */
  languages?: readonly string[];
  /** Whether it also loads into the workspace's own TypeScript version. */
  enableForWorkspaceTypeScriptVersions?: boolean;
  /** The configuration section VS Code sends it. */
  configNamespace?: string;
  /** The methods of the language service it replaces, once per project; the others stay as they are. */
  create(context: TypeScriptPluginContext): Partial<typescript.LanguageService>;
  getExternalFiles?: NonNullable<typescript.server.PluginModule["getExternalFiles"]>;
  onConfigurationChanged?(config: unknown): void;
}

/** Declares a TypeScript server plugin; `build` and `dev` write it into `contributes.typescriptServerPlugins`. */
export function defineTypeScriptPlugin(plugin: TypeScriptPlugin) {
  return {
    ...plugin,
    kind: TYPESCRIPT_PLUGIN_KIND
  };
}
