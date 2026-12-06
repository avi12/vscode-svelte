// @ts-check
// What the plugins take for Vite's dev server: its watcher, its messages to the running modules and the hooks of an
// edit. There is no HTTP server here, so a plugin's middleware is never asked
"use strict";
const { EventEmitter } = require("node:events");

/** @typedef {import("vite").Plugin} Plugin */
/** @typedef {import("./messages.cjs").HotPayload} HotPayload */

/**
 * @param {unknown} hook A hook as a function, or as an object with a `handler`.
 * @returns {Function | undefined}
 */
function handlerOf(hook) {
  const handler = typeof hook === "function" ? hook : Object(hook).handler;
  return typeof handler === "function" ? handler : undefined;
}

/**
 * @param {object} parts
 * @param {readonly Plugin[]} parts.plugins The config's own, in their order.
 * @param {import("vite").DevEnvironment} parts.environment
 * @param {(file: string) => void} parts.watch Called with each file a plugin asks to have watched.
 * @param {(payload: HotPayload) => void} parts.send Reaches `import.meta.hot.on` of the running modules.
 */
async function createDevServer({ plugins, environment, watch, send }) {
  const watcher = Object.assign(new EventEmitter(), {
    /** @param {string | string[]} files */
    add(files) {
      for (const file of [files].flat()) {
        watch(file);
      }

      return watcher;
    },
    unwatch: () => watcher
  });
  const received = new EventEmitter();
  const channel = {
    /**
     * @param {string | { type: string, event?: string, data?: unknown }} event
     * @param {unknown} [data]
     */
    send(event, data) {
      if (typeof event === "string") {
        send({
          event,
          data
        });
        return;
      }

      if (event.type === "custom" && event.event) {
        send({
          event: event.event,
          data: event.data
        });
      }
    },
    on: received.on.bind(received),
    off: received.off.bind(received)
  };
  const server = {
    config: environment.config,
    environments: {
      [environment.name]: environment
    },
    moduleGraph: environment.moduleGraph,
    pluginContainer: environment.pluginContainer,
    watcher,
    ws: channel,
    hot: channel,
    middlewares: {
      use() {}
    },
    httpServer: null
  };
  /** @type {Function[]} */
  const after = [];
  for (const plugin of plugins) {
    const made = await handlerOf(plugin.configureServer)?.call({ environment }, server);
    if (typeof made === "function") {
      after.push(made);
    }
  }
  for (const done of after) {
    await done();
  }

  return {
    /** A message of a running module's `import.meta.hot.send`. @param {HotPayload} payload */
    receive: ({ event, data }) => received.emit(event, data, channel),
    /**
     * Runs the hooks of an edit of `file`, as Vite does before it updates.
     * @param {{ file: string, read: () => Promise<string> }} edit
     * @returns {Promise<boolean>} Whether a plugin answered no modules, which leaves the update to it
     */
    async hotUpdate({ file, read }) {
      watcher.emit("change", file);
      const modules = [
        {
          id: file,
          file,
          url: file
        }
      ];
      let isHandled = false;
      for (const plugin of plugins) {
        const hook = handlerOf(plugin.hotUpdate) ?? handlerOf(plugin.handleHotUpdate);
        const answered = await hook?.call(
          { environment },
          {
            type: "update",
            file,
            timestamp: Date.now(),
            modules,
            read,
            server
          }
        );
        isHandled ||= Array.isArray(answered) && answered.length === 0;
      }
      return isHandled;
    }
  };
}

module.exports = { createDevServer };
