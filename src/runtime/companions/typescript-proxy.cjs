// @ts-check
// The TypeScript server plugin `dev` contributes in place of the extension's own, which tsserver would restart for as
// they come and go. It loads those its package.json lists, and on a change of the list wraps each project's language
// service anew. `vscode-dev` copies this file alone, so it requires nothing of the runtime
"use strict";
const { readFileSync, unwatchFile, watchFile } = require("node:fs");
const path = require("node:path");

/** How often the list is looked at: tsserver's own file watching is not a plugin's to use. */
const POLL_MILLISECONDS = 300;

/** @typedef {import("typescript").server.PluginModule} PluginModule */
/** @typedef {import("typescript").server.PluginCreateInfo} CreateInfo */
/** @typedef {import("typescript").server.PluginModuleFactory} Factory */
/** @typedef {{ name: string, entry: string }} Listed */
/** @typedef {{ info: CreateInfo, service: import("typescript").LanguageService }} Decorated */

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
  /** @type {unknown} */
  let config;

  /** @param {Listed} plugin */
  function instanceOf({ entry }) {
    let instance = instances.get(entry);
    if (!instance) {
      instance = /** @type {Factory} */ (require(entry))(modules);
      instances.set(entry, instance);

      if (config !== undefined) {
        instance.onConfigurationChanged?.(config);
      }
    }

    return instance;
  }

  /** The language service with every listed plugin around it. @param {CreateInfo} info */
  function decorate(info) {
    let service = info.languageService;
    for (const plugin of listed) {
      try {
        service = instanceOf(plugin).create({
          ...info,
          languageService: service,
          config: {
            ...info.config,
            name: plugin.name
          }
        });
      } catch (error) {
        info.project.projectService.logger.info(`${plugin.name}: ${String(error)}`);
      }
    }
    return service;
  }

  function reload() {
    const next = readListed(file);
    const isSame = next === undefined || JSON.stringify(next) === JSON.stringify(listed);
    if (isSame) {
      return;
    }

    listed = next;
    for (const decorated of projects) {
      decorated.service = decorate(decorated.info);
      decorated.info.project.refreshDiagnostics();
    }
  }
  unwatchFile(file);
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
      const decorated = {
        info,
        service: decorate(info)
      };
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
      config = next;
      for (const instance of instances.values()) {
        instance.onConfigurationChanged?.(next);
      }
    }
  };
}

module.exports = createProxy;
