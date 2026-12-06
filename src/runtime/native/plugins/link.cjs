// @ts-check
// The plugin sidecar as the loader holds it: requests go as they come and are answered in any order
"use strict";
const { fork } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");

const SIDECAR = path.join(__dirname, "sidecar.cjs");
const CLOSE_MILLISECONDS = 3000;

/** @typedef {import("./messages.cjs").Compiled} Compiled */
/** @typedef {import("./messages.cjs").SidecarMessage} SidecarMessage */
/**
 * @typedef {import("./messages.cjs").SidecarParts & {
 *   log: import("../../host/log.cjs").Log,
 *   onReconfigured: () => void,
 *   onHot: (payload: import("./messages.cjs").HotPayload) => void
 * }} PluginParts
 */

/** @param {PluginParts} parts */
function startPluginSidecar({ log, onReconfigured, onHot, ...parts }) {
  const child = fork(SIDECAR, [JSON.stringify(parts)], {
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
  /** @type {Map<number, PromiseWithResolvers<Compiled>>} */
  const pending = new Map();
  let requestCount = 0;
  const ended = new Promise(resolve => {
    child.once("exit", resolve);
  });

  for (const stream of [child.stdout, child.stderr]) {
    if (stream) {
      createInterface({ input: stream }).on("line", log);
    }
  }
  child.on("message", (/** @type {SidecarMessage} */ message) => {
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
    /** @param {{ id: string, source: string }} module */
    compile({ id, source }) {
      if (!child.connected) {
        return Promise.reject(new Error("The plugin sidecar has stopped"));
      }

      requestCount += 1;
      /** @type {PromiseWithResolvers<Compiled>} */
      const request = Promise.withResolvers();
      pending.set(requestCount, request);
      child.send({
        requestId: requestCount,
        id,
        source
      });
      return request.promise;
    },
    /** @param {import("./messages.cjs").HotPayload} hot */
    send(hot) {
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

module.exports = { startPluginSidecar };
