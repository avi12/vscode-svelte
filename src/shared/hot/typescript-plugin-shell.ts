// What `dev` installs as the plugin's `index.js`: tsserver loads a plugin once, so this stays and requires the
// implementation anew each time it changes, deciding each project's language service again. Nothing restarts
import { existsSync, readFileSync, watch } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type typescript from "typescript";

type Factory = typescript.server.PluginModuleFactory;
type Modules = Parameters<Factory>[0];

/** How long a change settles before it is read, as a copy writes in parts. */
const SETTLE_MILLISECONDS = 100;

/** One project the plugin decorates. */
interface Decorated {
  info: typescript.server.PluginCreateInfo;
  service: typescript.LanguageService;
}

/** What one call of the shell's factory holds, so that it can be made again. */
interface Instance {
  modules: Modules;
  module: typescript.server.PluginModule;
  projects: Set<Decorated>;
  /** The last configuration VS Code sent. */
  config?: unknown;
}

function isFactory(loaded: unknown): loaded is Factory {
  return typeof loaded === "function";
}

function isClosed(project: typescript.server.Project) {
  const { isClosed: check } = Object(project);
  return typeof check === "function" && check.call(project) === true;
}

/** A service tsserver and later plugins keep, whose every method asks the one `current` names at the call. */
function forwarding({
  base,
  current
}: {
  base: typescript.LanguageService;
  current: () => typescript.LanguageService;
}) {
  const forwarded = Object.keys(base).map(key => [
    key,
    (...parameters: unknown[]) => Object(current())[key](...parameters)
  ]);
  return Object.assign({ ...base }, Object.fromEntries(forwarded));
}

/** The factory over the implementation file, which exports a factory of its own. */
export function hotPluginFactory(implementation: string) {
  const load = createRequire(implementation);
  const instances = new Set<Instance>();

  function read() {
    delete load.cache[load.resolve(implementation)];
    const loaded: unknown = load(implementation);
    if (!isFactory(loaded)) {
      throw new TypeError(`${implementation} exports no plugin factory`);
    }

    return loaded;
  }

  let source = readFileSync(implementation, "utf8");
  let factory = read();
  let timer: NodeJS.Timeout | undefined;

  function replace(instance: Instance) {
    const module = factory(instance.modules);
    for (const decorated of instance.projects) {
      if (isClosed(decorated.info.project)) {
        instance.projects.delete(decorated);
        continue;
      }

      try {
        decorated.service = module.create(decorated.info);
        decorated.info.project.refreshDiagnostics();
      } catch (error) {
        // This project keeps its old service; the next change tries again
        decorated.info.project.projectService.logger.info(`${implementation}: ${String(error)}`);
      }
    }
    instance.module = module;

    if (instance.config !== undefined) {
      module.onConfigurationChanged?.(instance.config);
    }
  }

  function reload() {
    try {
      const next = readFileSync(implementation, "utf8");
      if (next === source) {
        return;
      }

      factory = read();
      source = next;
      for (const instance of instances) {
        replace(instance);
      }
    } catch (error) {
      // Such as a half-written file or a module that throws; the old one keeps answering
      console.error(error);
    }
  }

  const folder = path.dirname(implementation);
  const watcher = watch(folder, { persistent: false }, (_event, name) => {
    // A removed folder, such as of a companion VS Code dropped, is watched no further
    if (!existsSync(folder)) {
      watcher.close();
      return;
    }

    if (name === path.basename(implementation)) {
      clearTimeout(timer);
      timer = setTimeout(reload, SETTLE_MILLISECONDS).unref();
    }
  });
  watcher.on("error", () => watcher.close());

  function shell(modules: Modules) {
    const instance: Instance = {
      modules,
      module: factory(modules),
      projects: new Set()
    };
    instances.add(instance);
    return {
      create(info: typescript.server.PluginCreateInfo) {
        const decorated = {
          info,
          service: instance.module.create(info)
        };
        instance.projects.add(decorated);
        return forwarding({
          base: info.languageService,
          current: () => decorated.service
        });
      },
      getExternalFiles: (project: typescript.server.Project, updateLevel: typescript.ProgramUpdateLevel) =>
        instance.module.getExternalFiles?.(project, updateLevel) ?? [],
      onConfigurationChanged(config: unknown) {
        instance.config = config;
        instance.module.onConfigurationChanged?.(config);
      }
    } satisfies typescript.server.PluginModule;
  }
  return shell satisfies Factory;
}
