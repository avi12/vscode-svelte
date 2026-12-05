// @ts-check
// The installed extension's entry, and the one runtime module whose edit waits for a window reload. It only loads the
// session, and on an edit of the others hands what runs over to the session of the modules as they are on disk now
"use strict";
const path = require("node:path");

const SESSION = path.join(__dirname, "host", "session.cjs");

/** @typedef {import("./host/session.cjs").Startup} Startup */
/** @typedef {import("./host/session.cjs").Change} Change */
/** @typedef {import("./host/session.cjs").Session} Session */
/** @typedef {typeof import("./host/session.cjs").start} Start */

/** @returns {Start} */
function requireStart() {
  return require(SESSION).start;
}

/** The session of the modules as they are on disk now; on a failure the loaded ones stay. */
function requireStartAnew() {
  const folder = __dirname + path.sep;
  const loaded = Object.entries(require.cache).filter(([file]) => file.startsWith(folder) && file !== __filename);
  for (const [file] of loaded) {
    delete require.cache[file];
  }

  try {
    return requireStart();
  } catch (error) {
    Object.assign(require.cache, Object.fromEntries(loaded));
    throw error;
  }
}

/**
 * The extension's entry: activation starts a session, and each change of the runtime replaces it.
 * @param {Startup["options"]} options
 * @returns {{ activate(context: Startup["context"]): Promise<Record<string, unknown>>, deactivate(): Promise<void> }}
 */
function createLoader(options) {
  /** @type {Record<string, unknown>} */
  const exports = {};
  /** @type {{ start: Start, session: Session } | undefined} */
  let running;
  /** One replacement at a time. @type {Promise<void>} */
  let replacing = Promise.resolve();
  return {
    async activate(context) {
      /** @type {Startup} */
      const startup = {
        options,
        context,
        exports,
        replace(change) {
          replacing = replacing.then(() => replaceNow(change));
        }
      };
      /** @param {Change} change */
      async function replaceNow(change) {
        if (!running) {
          return;
        }

        const { start, session } = running;
        let next;
        try {
          next = requireStartAnew();
        } catch (error) {
          session.log(`Could not apply the changed loader\n${Object(error).stack ?? error}`);
          return;
        }

        const handed = await session.release(change);
        try {
          running = {
            start: next,
            session: await next({
              ...startup,
              handed
            })
          };
        } catch {
          // The failed start said why and ended what it was handed; what ran before starts again
          running = {
            start,
            session: await start(startup)
          };
        }
      }
      const start = requireStart();
      running = {
        start,
        session: await start(startup)
      };
      return exports;
    },
    async deactivate() {
      await replacing;
      const stopping = running;
      running = undefined;
      await stopping?.session.stop();
    }
  };
}

module.exports = { createLoader };
