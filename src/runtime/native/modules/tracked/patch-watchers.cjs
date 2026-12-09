// @ts-check
// File watchers, workers and process listeners end with their owner
"use strict";
const fileSystem = require("node:fs");
const workerThreads = require("node:worker_threads");
const { note } = require("./note-handle.cjs");

/** @typedef {import("./process-handles.cjs").Owner} Owner */
/** @typedef {import("./process-handles.cjs").OwnerOf} OwnerOf */
/** @typedef {import("./process-handles.cjs").Patch} Patch */

/** @param {{ patch: Patch, ownerOf: OwnerOf }} parts */
function patchWatchers({ patch, ownerOf }) {
  patch({
    target: fileSystem,
    name: "watch",
    around({ original, self, args, patched }) {
      const watcher = /** @type {fileSystem.FSWatcher} */ (original.apply(self, args));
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
        events: /** @type {AsyncIterable<unknown>} */ (
          original.call(self, filename, {
            ...given,
            signal
          })
        ),
        signal: own.signal
      });
    }
  });

  /** @type {NonNullable<ProxyHandler<typeof workerThreads.Worker>["construct"]>} */
  function construct(...[target, args, newTarget]) {
    const worker = new target(.../** @type {[string]} */ (args));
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
 * @param {{ events: AsyncIterable<unknown>, signal: AbortSignal }} parts
 * @yields What the watch yields.
 */
async function* untilSwapped({ events, signal }) {
  try {
    yield* events;
  } catch (error) {
    if (!signal.aborted) {
      throw error;
    }

    await new Promise(() => {});
  }
}

module.exports = { patchWatchers };
