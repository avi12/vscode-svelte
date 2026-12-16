// What happened to the extensions, found by comparing `extensions.all` before and after each change of it. VS Code
// says only that the list changed, and a disabled extension simply leaves it, so an uninstall is told from a disable
// by whether the extension's folder is still there; VS Code may delete a folder late, so that is best effort
import type { EditorHost, HostExtension } from "#web/core/host.ts";

import { PluginChange } from "./management-types.ts";
import type { ExtensionInfo } from "./management-types.ts";

/** The changes that tell what the extension is. */
type InfoChange = typeof PluginChange.INSTALLED | typeof PluginChange.ENABLED | typeof PluginChange.DISABLED;
type InfoListener = (info: ExtensionInfo) => void;
type IdListener = (id: string) => void;

interface Seen {
  info: ExtensionInfo;
  uri: string;
}

/**
 * Compares the extensions on each change of the list, while a listener wants it.
 *
 * @example
 *   const stop = watchExtensions({ host, describe }).subscribe({ change: "installed", emit: info => show(info) });
 */
export function watchExtensions({
  host,
  describe
}: {
  host: Pick<EditorHost, "extensions" | "onDidChangeExtensions" | "files">;
  describe: (extension: HostExtension) => ExtensionInfo;
}) {
  const infoListeners: Record<InfoChange, Set<InfoListener>> = {
    installed: new Set(),
    enabled: new Set(),
    disabled: new Set()
  };
  const idListeners = new Set<IdListener>();
  /** Every extension that left and may come back, by id. */
  const left = new Map<string, ExtensionInfo>();
  let listed = new Map<string, Seen>();
  let stopWatching: (() => void) | undefined;
  let comparing = Promise.resolve();

  function guarded(run: () => void) {
    try {
      run();
    } catch (error) {
      console.error("An event listener threw", error);
    }
  }

  function tellInfo({ change, info }: { change: InfoChange; info: ExtensionInfo }) {
    for (const listener of Array.from(infoListeners[change])) {
      guarded(() => listener(info));
    }
  }

  function tellId(id: string) {
    for (const listener of Array.from(idListeners)) {
      guarded(() => listener(id));
    }
  }

  function count() {
    return idListeners.size + Object.values(infoListeners).reduce((total, set) => total + set.size, 0);
  }

  function currentList() {
    return new Map(
      host.extensions().map(extension => [
        extension.id,
        {
          info: describe(extension),
          uri: extension.uri
        }
      ])
    );
  }

  async function compare() {
    const now = currentList();
    for (const [id, { info }] of now) {
      if (listed.has(id)) {
        continue;
      }

      if (left.delete(id)) {
        tellInfo({
          change: PluginChange.ENABLED,
          info
        });
      } else {
        tellInfo({
          change: PluginChange.INSTALLED,
          info
        });
      }
    }

    for (const [id, { info, uri }] of listed) {
      if (now.has(id)) {
        continue;
      }

      const stillThere = await Promise.resolve(host.files.stat(uri)).catch(() => undefined);
      if (stillThere === undefined) {
        tellId(id);
      } else {
        left.set(id, info);
        tellInfo({
          change: PluginChange.DISABLED,
          info: {
            ...info,
            enabled: false
          }
        });
      }
    }

    listed = now;
  }

  function start() {
    listed = currentList();
    const watching = host.onDidChangeExtensions(() => {
      comparing = comparing.then(compare).catch((error: unknown) => console.error(error));
    });
    stopWatching = () => watching.dispose();
  }

  function started() {
    if (count() === 1) {
      start();
    }
  }

  function stopped() {
    if (count() === 0) {
      stopWatching?.();
      stopWatching = undefined;
      left.clear();
    }
  }

  return {
    /** Tells `emit` the extension each time `change` happens, until what it returns is called. */
    info({ change, emit }: { change: InfoChange; emit: InfoListener }) {
      infoListeners[change].add(emit);
      started();
      return () => {
        infoListeners[change].delete(emit);
        stopped();
      };
    },
    /** Tells `emit` the id of each extension uninstalled, until what it returns is called. */
    uninstalled(emit: IdListener) {
      idListeners.add(emit);
      started();
      return () => {
        idListeners.delete(emit);
        stopped();
      };
    }
  };
}
