// @ts-check
// The TypeScript server plugin `dev` contributes in place of the extension's own, which tsserver would restart for as
// they come and go. It loads those its package.json lists, and on a change of the list wraps each project's language
// service anew. `vscode-dev` copies this file alone, so it requires nothing of the runtime
"use strict";
const { readFileSync, watchFile } = require("node:fs");
const path = require("node:path");

/** How often the list is looked at: tsserver's own file watching is not a plugin's to use. */
const POLL_MILLISECONDS = 300;

/** @typedef {import("../../shared/hot/typescript-plugin-shell.ts").HotPluginModule} PluginModule */
/** @typedef {import("typescript").server.PluginCreateInfo} CreateInfo */
/** @typedef {import("typescript").server.PluginModuleFactory} Factory */
/** @typedef {{ name: string, entry: string }} Listed */
/**
 * One project, its service as decorated now, and the plugins that decorated it, oldest first.
 * @typedef {object} Decorated
 * @property {CreateInfo} info  What tsserver made the project's plugin with
 * @property {import("typescript").LanguageService} service  Every layer around it
 * @property {PluginModule[]} layers  To release before the next ones
 */

/** The plugins listed now, none while the file is half written. @param {string} file @returns {Listed[] | undefined} */
function readListed(file) {
  try {
    return Object(JSON.parse(readFileSync(file, "utf8"))).plugins ?? [];
  } catch {
    return undefined;
  }
}

/**
 * @param {Parameters<Factory>[0] & { listFile?: string }} modules What tsserver gives a plugin; a test names the
 *   package.json that lists the plugins
 * @returns {PluginModule}
 */
function createProxy(modules) {
  const file = modules.listFile ?? path.join(__dirname, "package.json");
  let listed = readListed(file) ?? [];
  /** @type {Map<string, PluginModule>} */
  const instances = new Map();
  /** @type {Set<Decorated>} */
  const projects = new Set();
  /** Each plugin's configuration by its name, which together are the proxy's own. @type {Record<string, unknown>} */
  let configurations = {};

  /** @param {Listed} plugin */
  function instanceOf({ name, entry }) {
    let instance = instances.get(entry);
    if (!instance) {
      instance = /** @type {Factory} */ (require(entry))(modules);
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
   * @param {Decorated} decorated
   */
  function decorate(decorated) {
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
                ...Object(configurations[plugin.name]),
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

  /** @param {Decorated} decorated */
  function redecorate(decorated) {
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
  watchFile(
    file,
    {
      interval: POLL_MILLISECONDS,
      persistent: false
    },
    reload
  );

  return {
    create(info) {
      // A project made after `configurePlugin` is given what was sent as its configuration
      configurations = {
        ...info.config,
        ...configurations
      };
      /** @type {Decorated} */
      const decorated = {
        info,
        service: info.languageService,
        layers: []
      };
      decorate(decorated);
      projects.add(decorated);
      // Every method asks the services as they are at the call
      const forwarded = Object.keys(info.languageService).map(key => [
        key,
        (/** @type {unknown[]} */ ...parameters) => Object(decorated.service)[key](...parameters)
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
}

module.exports = createProxy;
