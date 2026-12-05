// A plugin's definition in the shape tsserver loads, `module.exports = factory`
import type typescript from "typescript";

import type { TypeScriptPlugin } from "#entrypoint/typescript-plugin.ts";

type Modules = Parameters<typescript.server.PluginModuleFactory>[0];

/** The factory tsserver calls with its own TypeScript. */
export function pluginFactory(plugin: TypeScriptPlugin) {
  function factory({ typescript: running }: Modules) {
    const module: typescript.server.PluginModule = {
      create: info => ({
        ...info.languageService,
        ...plugin.create({
          typescript: running,
          info
        })
      })
    };
    // tsserver calls each only when the module has it
    if (plugin.getExternalFiles !== undefined) {
      module.getExternalFiles = plugin.getExternalFiles.bind(plugin);
    }

    if (plugin.onConfigurationChanged !== undefined) {
      module.onConfigurationChanged = plugin.onConfigurationChanged.bind(plugin);
    }

    return module;
  }
  return factory satisfies typescript.server.PluginModuleFactory;
}
