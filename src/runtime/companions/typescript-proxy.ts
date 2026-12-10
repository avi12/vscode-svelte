// The TypeScript server plugin `dev` contributes in place of the extension's own, which tsserver would restart for as
// they come and go. It loads those its package.json lists, and on a change of the list wraps each project's language
// service anew. `vscode-dev` copies this file and `poll-file.cjs` beside it, so it requires nothing else of
// the runtime

import { readFileSync } from "node:fs";
import path from "node:path";

import type { LanguageService, server } from "typescript";

import type { HotPluginModule } from "#shared/hot/typescript-plugin-shell.ts";

import { pollContents } from "./poll-file.ts";

type PluginModule = HotPluginModule;
type CreateInfo = server.PluginCreateInfo;
type Factory = server.PluginModuleFactory;
interface Listed {
  name: string;
  entry: string;
}
/** One project, its service as decorated now, and the plugins that decorated it, oldest first. */
interface Decorated {
  /** What tsserver made the project's plugin with */
  info: CreateInfo;
  /** Every layer around it */
  service: LanguageService;
  /** To release before the next ones */
  layers: PluginModule[];
}

// Checked here rather than with zod, which tsserver's copy of this file cannot load
function isListed(value: unknown): value is Listed {
  return typeof value === "object" && value !== null && "name" in value && "entry" in value;
}

function isFactory(value: unknown): value is Factory {
  return typeof value === "function";
}

/** A plugin's configuration, which is none unless it was sent as an object. */
function asConfiguration(sent: unknown) {
  return typeof sent === "object" ? sent : undefined;
}

/** Calls the method of a language service as it is now, on that service. */
function callService({ service, key, parameters }: { service: LanguageService; key: string; parameters: unknown[] }) {
  const method: unknown = Object.entries(service).find(([name]) => name === key)?.[1];
  if (typeof method !== "function") {
    throw new TypeError(`The language service has no ${key} now`);
  }

  return method.apply(service, parameters);
}

/** The plugins listed now, none while the file is half written. */
function readListed(file: string) {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const plugins = (typeof parsed === "object" && parsed !== null && "plugins" in parsed && parsed.plugins) || [];
    return Array.isArray(plugins) && plugins.every(isListed) ? plugins : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The TypeScript server plugin that hosts the extension's own plugins and reloads them.
 *
 * @param modules - What tsserver gives a plugin; a test names the
 * package.json that lists the plugins
 */
export function createProxy(modules: Parameters<Factory>[0] & { listFile?: string }) {
  const file = modules.listFile ?? path.join(__dirname, "package.json");
  let listed = readListed(file) ?? [];

  const instances: Map<string, PluginModule> = new Map();

  const projects: Set<Decorated> = new Set();
  /** Each plugin's configuration by its name, which together are the proxy's own. */
  let configurations: Record<string, unknown> = {};

  function instanceOf({ name, entry }: Listed) {
    let instance = instances.get(entry);
    if (!instance) {
      const factory: unknown = require(entry);
      if (!isFactory(factory)) {
        throw new TypeError(`${entry} does not export a plugin factory`);
      }

      instance = factory(modules);
      instances.set(entry, instance);

      if (configurations[name] !== undefined) {
        instance.onConfigurationChanged?.(configurations[name]);
      }
    }

    return instance;
  }

  /**
   * Puts every listed plugin around the project's language service anew, after undoing, newest first, what those
   * before them changed on its host.
   */
  function decorate(decorated: Decorated) {
    const { info, layers } = decorated;
    for (const layer of layers.splice(0).reverse()) {
      layer.release?.(info.project);
    }

    let service = info.languageService;
    for (const plugin of listed) {
      try {
        const instance = instanceOf(plugin);
        service = instance.create(
          Object.assign(
            {
              ...info,
              languageService: service,
              config: {
                ...asConfiguration(configurations[plugin.name]),
                name: plugin.name
              }
            },
            {
              redecorate: () => redecorate(decorated)
            }
          )
        );
        layers.push(instance);
      } catch (error) {
        info.project.projectService.logger.info(`${plugin.name}: ${String(error)}`);
      }
    }
    decorated.service = service;
  }

  function redecorate(decorated: Decorated) {
    decorate(decorated);
    decorated.info.project.refreshDiagnostics();
  }

  function reload() {
    const next = readListed(file);
    const isSame = next === undefined || JSON.stringify(next) === JSON.stringify(listed);
    if (isSame) {
      return;
    }

    listed = next;
    for (const decorated of projects) {
      redecorate(decorated);
    }
  }
  // tsserver makes a proxy per project, so each adds a watcher and removes none of the others'
  // Looked at by polling: tsserver's own file watching is not a plugin's to use
  pollContents({
    file,
    onChange: reload,
    isPersistent: false
  });

  const proxy: PluginModule = {
    create(info) {
      // A project made after `configurePlugin` is given what was sent as its configuration
      configurations = {
        ...info.config,
        ...configurations
      };

      const decorated: Decorated = {
        info,
        service: info.languageService,
        layers: []
      };
      decorate(decorated);
      projects.add(decorated);
      // Every method asks the services as they are at the call
      const forwarded = Object.keys(info.languageService).map(key => [
        key,
        (...parameters: unknown[]) =>
          callService({
            service: decorated.service,
            key,
            parameters
          })
      ]);
      return Object.assign({ ...info.languageService }, Object.fromEntries(forwarded));
    },
    getExternalFiles: (project, updateLevel) =>
      listed.flatMap(plugin => instanceOf(plugin).getExternalFiles?.(project, updateLevel) ?? []),
    onConfigurationChanged(next) {
      const previous = configurations;
      configurations = { ...next };
      for (const { name, entry } of listed) {
        const isNews = JSON.stringify(configurations[name]) !== JSON.stringify(previous[name]);
        if (isNews) {
          instances.get(entry)?.onConfigurationChanged?.(configurations[name]);
        }
      }
    }
  };
  return proxy;
}
