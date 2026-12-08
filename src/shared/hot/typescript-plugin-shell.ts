// What `dev` installs as the plugin's `index.js`: tsserver loads a plugin once, so this stays and requires the
// implementation anew each time it changes, deciding each project's language service again. Nothing restarts
import { existsSync, readFileSync, watch } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type typescript from "typescript";

import { recordPatches } from "./host-patches.ts";

type Factory = typescript.server.PluginModuleFactory;
type Modules = Parameters<Factory>[0];

/** How long a change settles before it is read, as a copy writes in parts. */
const SETTLE_MILLISECONDS = 100;

/** What `dev`'s proxy plugin adds to a project's info. */
export interface HotCreateInfo extends typescript.server.PluginCreateInfo {
  /** Makes every plugin's service for the project again, as the plugins are layers of one another. */
  redecorate?: () => void;
}

/** What `dev`'s proxy plugin asks of the plugins behind it. */
export interface HotPluginModule extends typescript.server.PluginModule {
  /** Undoes what the plugin changed on the project's host. */
  release?: (project: typescript.server.Project) => void;
}

/** One project the plugin decorates. */
interface Decorated {
  info: HotCreateInfo;
  service: typescript.LanguageService;
  /** Puts the host back as `create` found it. */
  restore: () => void;
}

/** What one call of the shell's factory holds, so that it can be made again. */
interface Instance {
  modules: Modules;
  module: typescript.server.PluginModule;
  projects: Map<typescript.server.Project, Decorated>;
  /** The module that last made each project's service, for when a newer one throws. */
  working: WeakMap<typescript.server.Project, typescript.server.PluginModule>;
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

/** The project's service by the newest module, or by the last one that made it if that throws. */
function decorate({ instance, info }: { instance: Instance; info: HotCreateInfo }) {
  function make(module: typescript.server.PluginModule) {
    const { result, restore } = recordPatches({
      target: info.languageServiceHost,
      run: () => module.create(info)
    });
    instance.working.set(info.project, module);
    return {
      info,
      service: result,
      restore
    };
  }

  try {
    return make(instance.module);
  } catch (error) {
    const previous = instance.working.get(info.project);
    if (previous === undefined) {
      throw error;
    }

    info.project.projectService.logger.info(String(error));
    return make(previous);
  }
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

  function remake({ instance, decorated }: { instance: Instance; decorated: Decorated }) {
    const { info } = decorated;
    // Behind the proxy, which releases this and the other plugins and then asks each again
    if (info.redecorate !== undefined) {
      info.redecorate();
      return;
    }

    decorated.restore();
    Object.assign(
      decorated,
      decorate({
        instance,
        info
      })
    );
    info.project.refreshDiagnostics();
  }

  function replace(instance: Instance) {
    instance.module = factory(instance.modules);
    for (const [project, decorated] of Array.from(instance.projects)) {
      if (isClosed(project)) {
        instance.projects.delete(project);
        continue;
      }

      try {
        remake({
          instance,
          decorated
        });
      } catch (error) {
        // The next change tries again
        project.projectService.logger.info(`${implementation}: ${String(error)}`);
      }
    }

    if (instance.config !== undefined) {
      instance.module.onConfigurationChanged?.(instance.config);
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
      projects: new Map(),
      working: new WeakMap()
    };
    instances.add(instance);
    return {
      create(info: HotCreateInfo) {
        const decorated = decorate({
          instance,
          info
        });
        instance.projects.set(info.project, decorated);
        return forwarding({
          base: info.languageService,
          current: () => decorated.service
        });
      },
      release(project: typescript.server.Project) {
        instance.projects.get(project)?.restore();
        instance.projects.delete(project);
      },
      getExternalFiles: (project: typescript.server.Project, updateLevel: typescript.ProgramUpdateLevel) =>
        instance.module.getExternalFiles?.(project, updateLevel) ?? [],
      onConfigurationChanged(config: unknown) {
        instance.config = config;
        instance.module.onConfigurationChanged?.(config);
      }
    } satisfies HotPluginModule;
  }
  return shell satisfies Factory;
}
