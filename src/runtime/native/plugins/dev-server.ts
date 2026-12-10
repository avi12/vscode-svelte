// What the plugins take for Vite's dev server: its watcher, its messages to the running modules and the hooks of an
// edit. There is no HTTP server here, so a plugin's middleware is never asked

import { EventEmitter } from "node:events";

import type { Plugin } from "vite";
import type { DevEnvironment } from "vite";

import { isFunction, isObject } from "#runtime/shared/zod/shapes.ts";

import type { HotPayload } from "./messages.ts";

/** The function of a plugin hook, whether it is written as one or as an object with a handler. */
function handlerOf(hook: unknown) {
  if (isFunction(hook)) {
    return hook;
  }

  const handler = isObject(hook) ? hook["handler"] : undefined;
  return isFunction(handler) ? handler : undefined;
}

/** The parts of a Vite dev server that the plugins ask for. */
export async function createDevServer({
  plugins,
  environment,
  watch,
  send
}: {
  /** The config's own, in their order. */
  plugins: readonly Plugin[];
  environment: DevEnvironment;
  /** Called with each file a plugin asks to have watched. */
  watch: (file: string) => void;
  /** Reaches `import.meta.hot.on` of the running modules. */
  send: (payload: HotPayload) => void;
}) {
  const watcher = Object.assign(new EventEmitter(), {
    add(files: string | string[]) {
      for (const file of [files].flat()) {
        watch(file);
      }

      return watcher;
    },
    unwatch: () => watcher
  });
  const received = new EventEmitter();
  const channel = {
    send(
      event:
        | string
        | {
            type: string;
            event?: string;
            data?: unknown;
          },
      data?: unknown
    ) {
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

  const after: (() => unknown)[] = [];
  for (const plugin of plugins) {
    const made = await handlerOf(plugin.configureServer)?.call({ environment }, server);
    if (isFunction(made)) {
      after.push(made);
    }
  }
  for (const done of after) {
    await done();
  }

  return {
    /** A message of a running module's `import.meta.hot.send`. */
    receive: ({ event, data }: HotPayload) => received.emit(event, data, channel),
    /**
     * Runs the hooks of an edit of `file`, as Vite does before it updates.
     * @returns Whether a plugin answered no modules, which leaves the update to it
     */
    async hotUpdate({ file, read }: { file: string; read: () => Promise<string> }) {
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
