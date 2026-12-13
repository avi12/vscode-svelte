// What a graph's modules reach their tracked timers and builtins by, and which version of a module owns what it made
// while it was first evaluated

import type { Handles } from "#runtime/live/handles/registry.ts";
import { processWide } from "#runtime/shared/process-wide.ts";

import { claimWith } from "./process-handles.ts";
import { createStackOwner } from "./stack-owner.ts";
import { createTrackedBuiltins } from "./tracked-builtins.ts";

/** The global by which each graph's modules reach their timers and builtins. */
const HANDLE_REGISTRY = "vscodeHotHandles";
/** The URL scheme of the modules that stand for the tracked builtins, followed by the token and the builtin's name. */
const BUILTIN_SCHEME = "vscode-hot-node:";
const NODE_PREFIX = /^node:/u;

interface Version {
  id: string;
  url: string;
}

/** The tracked functions of the graphs in this process, by token. */
function registries() {
  return processWide({
    key: HANDLE_REGISTRY,
    is: isRegistries,
    create: () => new Map<string, Reached>()
  });
}

/** What a graph's modules reach by its token. */
interface Reached {
  modules: ReturnType<typeof createTrackedBuiltins>["modules"];
  timersOf(url: string): unknown;
}

function isRegistries(value: unknown): value is Map<string, Reached> {
  return value instanceof Map;
}

/** Keeps the handles each module opened, so that they can be closed when it is swapped out. */
export function handleRegistry({
  handles,
  token,
  isDependency,
  fetch: ownFetch,
  onRead
}: {
  handles: Handles;
  token: string;
  isDependency?: ((file: string) => boolean) | undefined;
  /** Told of a file a project module reads, with the module's file. */
  onRead?: ((read: { module: string; file: string }) => void) | undefined;
  /** The graph's own, for `globalThis.fetch` called by its code. */
  fetch?: typeof fetch | undefined;
}) {
  const { timersFor, modules } = createTrackedBuiltins(handles);
  const reach = `globalThis.${HANDLE_REGISTRY}.get(${JSON.stringify(token)})`;
  const scheme = `${BUILTIN_SCHEME}${token}:`;
  /** The versions that have run through once. */
  const evaluated: Set<string> = new Set();
  /** The version of each module that ran last. */
  const current: Map<string, string> = new Map();
  /** The file of each version that asked for timers. */
  const files: Map<string, string> = new Map();

  const stackOwner = createStackOwner({
    handles,
    isDependency,
    fetch: ownFetch,
    onRead
  });
  const unclaim = claimWith({
    token,
    claimant: stackOwner.claim
  });
  registries().set(token, {
    modules,
    timersOf(url: string) {
      const file = files.get(url) ?? url;
      return timersFor(() =>
        evaluated.has(url)
          ? undefined
          : {
              key: url,
              file
            }
      );
    }
  });

  return {
    /** A version not evaluated yet: what it makes while it is, is its own. */
    added: stackOwner.added,
    /** The expression that answers a version's timer functions. */
    timersOf({ url, file }: { url: string; file: string }) {
      files.set(url, file);
      return `${reach}.timersOf(${JSON.stringify(url)})`;
    },
    /** The URL of the module that stands for a tracked builtin; nothing for any other specifier. */
    resolve(specifier: string) {
      const name = specifier.replace(NODE_PREFIX, "");
      return modules.has(name) ? `${scheme}${name}` : undefined;
    },
    /** What the module at the URL stands for; nothing when it is no such module. */
    standInOf(url: string) {
      if (!url.startsWith(scheme)) {
        return undefined;
      }

      const name = url.slice(scheme.length);
      return {
        expression: `${reach}.modules.get(${JSON.stringify(name)})`,
        value: modules.get(name)
      };
    },
    /** A version is part of an import that succeeded, so what the one before it made on its own ends. */
    ran({ id, url }: Version) {
      evaluated.add(url);
      stackOwner.settled(url);
      const previous = current.get(id);
      current.set(id, url);

      if (previous !== undefined && previous !== url) {
        handles.releaseModule(previous);
      }
    },
    /** A version that will never run through. */
    dropped({ url }: Version) {
      stackOwner.settled(url);
      handles.releaseModule(url);
    },
    close() {
      unclaim();
      registries().delete(token);
      for (const url of current.values()) {
        handles.releaseModule(url);
      }
    }
  };
}
