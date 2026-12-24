// Questions about the modules the runner evaluated: what an edit made stale, and which entrypoint a module serves

import path from "node:path";

import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";

/** What either engine tells of a module it evaluated. */
export interface HostModule {
  /** Names it within its engine. */
  id: string;
  /** The file it was read from. */
  file: string;
  /** The ids of the modules that import it. */
  importers: Set<string>;
  /** What it exports, as the engine keeps it. */
  exports?: unknown;
  /** How stack frames name it, when not by its file. */
  stackName?: string;
}
/** The modules an engine evaluated. */
export interface HostModules {
  /** Every module known, by id. */
  idToModuleMap: Map<string, HostModule>;
  /** One of them. */
  getModuleById: (id: string) => HostModule | undefined;
}

/** How many frames of a stack are searched for a module of the extension. */
const STACK_FRAMES = 40;

/**
 * The modules named by `ids` that the runner evaluated, plus everything that imports them, transitively: the only
 * modules whose instances go stale. Everything else keeps its instance and its state.
 */
export function collectStaleModules({ evaluatedModules, ids }: { evaluatedModules: HostModules; ids: string[] }) {
  const staleModules: Set<HostModule> = new Set();
  const pending = [...ids];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const module = evaluatedModules.getModuleById(id);
    if (!module || staleModules.has(module)) {
      continue;
    }

    staleModules.add(module);
    pending.push(...module.importers);
  }
  return staleModules;
}

/** The ids of the modules in `files` and of all that they import, through any other. */
export function modulesReachedFrom({ evaluatedModules, files }: { evaluatedModules: HostModules; files: string[] }) {
  const reached: Set<string> = new Set();
  if (files.length === 0) {
    return reached;
  }

  const imports: Map<string, string[]> = new Map();
  const pending: string[] = [];
  for (const { id, file, importers } of evaluatedModules.idToModuleMap.values()) {
    if (files.includes(path.resolve(file))) {
      pending.push(id);
    }

    for (const importer of importers) {
      imports.set(importer, [...(imports.get(importer) ?? []), id]);
    }
  }
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (!reached.has(id)) {
      reached.add(id);
      pending.push(...(imports.get(id) ?? []));
    }
  }
  return reached;
}

/**
 * Tells which entrypoint the running code serves, for a registration made outside any entrypoint's async context,
 * such as from a provider method VS Code calls: the nearest module on the stack that only one entrypoint imports.
 */
export function createOwnerLookup({
  evaluatedModules,
  discover
}: {
  evaluatedModules: HostModules;
  discover: () => HostEntrypoint[];
}) {
  return () => {
    const modules = [...evaluatedModules.idToModuleMap.values()];
    for (const frame of stackFrames()) {
      const module = modules.find(({ file, stackName = file }) => frame.includes(`${stackName}:`));
      if (!module) {
        continue;
      }

      const importers = collectStaleModules({
        evaluatedModules,
        ids: [module.id]
      });
      const files = new Set([...importers].map(({ file }) => path.resolve(file)));
      const owners = discover().filter(({ file }) => files.has(file));
      if (owners.length === 1) {
        return owners[0]?.name;
      }
    }
    return undefined;
  };
}

function stackFrames() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_FRAMES;
  const { stack = "" } = new Error("Where the call comes from");
  Error.stackTraceLimit = limit;
  return stack.split("\n");
}
