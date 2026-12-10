// The plugin sidecar as the loader holds it: requests go as they come and are answered in any order

import { fork } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

import type { Log } from "#runtime/host/log.ts";

import type { Compiled } from "./messages.ts";
import type { SidecarMessage } from "./messages.ts";
import type { HotPayload, SidecarParts } from "./messages.ts";

const CLOSE_MILLISECONDS = 3000;

type PluginParts = SidecarParts & {
  log: Log;
  onReconfigured: () => void;
  onHot: (payload: HotPayload) => void;
  /** The module that runs in the sidecar's process. */
  entry?: string;
};

/** Starts the process that runs the Vite plugins, and talks to it. */
export function startPluginSidecar({
  log,
  onReconfigured,
  onHot,
  // The installed copy's compiled module; `dev --web`, which runs the sources, names its own
  entry = path.join(__dirname, "sidecar.cjs"),
  ...parts
}: PluginParts) {
  const child = fork(entry, [JSON.stringify(parts)], {
    cwd: parts.root,
    // None of the extension host's own, such as its inspector's
    execArgv: [],
    // VS Code's executable runs as Node only when told to
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1"
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"]
  });

  const pending: Map<number, PromiseWithResolvers<Compiled>> = new Map();
  let requestCount = 0;
  const ended = new Promise(resolve => {
    child.once("exit", resolve);
  });

  for (const stream of [child.stdout, child.stderr]) {
    if (stream) {
      createInterface({ input: stream }).on("line", log);
    }
  }
  child.on("message", (message: SidecarMessage) => {
    if ("isConfigChanged" in message) {
      onReconfigured();
      return;
    }

    if ("hot" in message) {
      onHot(message.hot);
      return;
    }

    pending.get(message.requestId)?.resolve(message);
    pending.delete(message.requestId);
  });
  child.on("error", error => log(`The plugin sidecar: ${error.message}`));
  child.on("exit", code => {
    for (const request of pending.values()) {
      request.reject(new Error(`The plugin sidecar stopped (exit ${code})`));
    }
    pending.clear();
  });

  return {
    compile({ id, source }: { id: string; source: string }) {
      if (!child.connected) {
        return Promise.reject(new Error("The plugin sidecar has stopped"));
      }

      requestCount += 1;

      const request: PromiseWithResolvers<Compiled> = Promise.withResolvers();
      pending.set(requestCount, request);
      child.send({
        requestId: requestCount,
        id,
        source
      });
      return request.promise;
    },
    send(hot: HotPayload) {
      if (child.connected) {
        child.send({ hot });
      }
    },
    /** Lets the plugins end, as `buildEnd` and `closeBundle` expect, but not for longer than {@link CLOSE_MILLISECONDS}. */
    async close() {
      if (child.connected) {
        child.send({ isClosing: true });
      }

      const timer = setTimeout(() => child.kill(), CLOSE_MILLISECONDS);
      await ended;
      clearTimeout(timer);
    }
  };
}
