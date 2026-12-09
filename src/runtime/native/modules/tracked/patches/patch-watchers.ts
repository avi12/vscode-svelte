// File watchers, workers and process listeners end with their owner

import fileSystem from "node:fs";
import workerThreads from "node:worker_threads";

import { note } from "./note-handle.ts";
import type { OwnerOf } from "./process-handles.ts";
import type { Patch } from "./process-handles.ts";

/**
 *
 */
export function patchWatchers({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
  patch({
    target: fileSystem,
    name: "watch",
    around({ original, self, args, patched }) {
      const watcher = original.apply(self, args) as fileSystem.FSWatcher;
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      if (owner) {
        watcher.once("close", () => owner.forget(watcher));
        note({
          owner,
          handle: watcher,
          end: () => watcher.close()
        });
      }

      return watcher;
    }
  });
  patch({
    target: fileSystem,
    name: "watchFile",
    around({ original, self, args, patched }) {
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      const watcher = original.apply(self, args);
      if (owner) {
        const listener = args.at(-1);
        note({
          owner,
          handle: listener,
          end: () => fileSystem.unwatchFile(args[0], listener)
        });
      }

      return watcher;
    }
  });
  patch({
    target: fileSystem.promises,
    name: "watch",
    around({ original, self, args, patched }) {
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      if (!owner) {
        return original.apply(self, args);
      }

      const [filename, options] = args;
      const own = new AbortController();
      const given = typeof options === "string" ? { encoding: options } : options;
      const signal = given?.signal ? AbortSignal.any([given.signal, own.signal]) : own.signal;
      note({
        owner,
        handle: own,
        end: () => own.abort()
      });
      return untilSwapped({
        events: original.call(self, filename, {
          ...given,
          signal
        }) as AsyncIterable<unknown>,
        signal: own.signal
      });
    }
  });

  function construct(
    ...[target, args, newTarget]: Parameters<NonNullable<ProxyHandler<typeof workerThreads.Worker>["construct"]>>
  ) {
    const worker = new target(...(args as [string]));
    // A subclass keeps its own prototype
    Object.setPrototypeOf(worker, newTarget.prototype);
    const owner = ownerOf({
      isFrequent: false,
      below: construct
    });
    if (owner) {
      worker.once("exit", () => owner.forget(worker));
      note({
        owner,
        handle: worker,
        isResource: true,
        end: () => worker.terminate()
      });
    }

    return worker;
  }
  Object.assign(workerThreads, { Worker: new Proxy(workerThreads.Worker, { construct }) });

  for (const name of ["on", "addListener", "prependListener"]) {
    patch({
      target: process,
      name,
      around({ original, self, args, patched }) {
        const [event, listener] = args;
        const owner = ownerOf({
          isFrequent: false,
          below: patched
        });
        if (owner) {
          note({
            owner,
            handle: listener,
            end: () => process.removeListener(event, listener)
          });
        }

        return original.apply(self, args);
      }
    });
  }
}

/**
 * The events of a watch, which neither end nor throw once its generation is gone.
 * @yields What the watch yields.
 */
async function* untilSwapped({ events, signal }: { events: AsyncIterable<unknown>; signal: AbortSignal }) {
  try {
    yield* events;
  } catch (error) {
    if (!signal.aborted) {
      throw error;
    }

    await new Promise(() => {});
  }
}
