// File watchers, workers and process listeners end with their owner

import fileSystem from "node:fs";
import workerThreads from "node:worker_threads";

import { note } from "#runtime/native/modules/tracked/note-handle.ts";
import type { OwnerOf } from "#runtime/native/modules/tracked/process-handles.ts";
import type { Patch } from "#runtime/native/modules/tracked/process-handles.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isFunction, isObject, membersOf } from "#runtime/shared/zod/shapes.ts";

const isWatcher = lazyGuard(z =>
  z.custom<Pick<fileSystem.FSWatcher, "close" | "once">>(
    value => typeof membersOf(value)["close"] === "function" && typeof membersOf(value)["once"] === "function"
  )
);

const isConstructor = lazyGuard(z =>
  z.custom<new (...parameters: unknown[]) => workerThreads.Worker>(value => typeof value === "function")
);

const isEvents = lazyGuard(z =>
  z.custom<AsyncIterable<unknown>>(value => typeof membersOf(value)[Symbol.asyncIterator] === "function")
);

/** Makes watchers and workers that a module starts end with it. */
export function patchWatchers({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
  patch({
    target: fileSystem,
    name: "watch",
    around({ original, self, args, patched }) {
      const watcher = original.apply(self, args);
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      const isTracked = owner !== undefined && isWatcher(watcher);
      if (isTracked) {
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
          end() {
            const unwatch: unknown = fileSystem.unwatchFile;
            if (isFunction(unwatch)) {
              unwatch.call(fileSystem, args[0], listener);
            }
          }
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
      const named = typeof options === "string" ? { encoding: options } : options;
      const given = isObject(named) ? named : undefined;
      const outer = given?.["signal"];
      const signal = outer instanceof AbortSignal ? AbortSignal.any([outer, own.signal]) : own.signal;
      note({
        owner,
        handle: own,
        end: () => own.abort()
      });
      const events = original.call(self, filename, {
        ...given,
        signal
      });
      return isEvents(events)
        ? untilSwapped({
            events,
            signal: own.signal
          })
        : events;
    }
  });

  function construct(
    ...[target, args, newTarget]: Parameters<NonNullable<ProxyHandler<typeof workerThreads.Worker>["construct"]>>
  ) {
    const constructed: unknown = target;
    if (!isConstructor(constructed)) {
      throw new TypeError("Worker is not a constructor");
    }

    const worker = new constructed(...args);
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
            end() {
              const remove: unknown = process.removeListener;
              if (isFunction(remove)) {
                remove.call(process, event, listener);
              }
            }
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
