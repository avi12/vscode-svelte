// The installed extension's entry, and the one runtime module whose edit waits for a window reload. It only loads the
// session, and on an edit of the others hands what runs over to the session of the modules as they are on disk now

import path from "node:path";

import { loadWhenHandlesAllow } from "./handle-exhaustion.ts";
import type * as sessionTypes from "./host/session.ts";
import type { Change, Session, Startup } from "./host/session.ts";

const SESSION = path.join(__dirname, "host", "session.cjs");

type Start = typeof sessionTypes.start;

/** What the loader's entry does. */
interface Loader {
  activate(context: Startup["context"]): Promise<unknown>;
  deactivate(): Promise<void>;
}

function requireStart() {
  const found: typeof sessionTypes = require(SESSION);
  return found.start;
}

/** The session of the modules as they are on disk now; on a failure the loaded ones stay. */
async function requireStartAnew() {
  const folder = __dirname + path.sep;
  const loaded = Object.entries(require.cache).filter(([file]) => file.startsWith(folder) && file !== __filename);
  for (const [file] of loaded) {
    delete require.cache[file];
  }

  try {
    return await loadWhenHandlesAllow({ load: requireStart });
  } catch (error) {
    Object.assign(require.cache, Object.fromEntries(loaded));
    throw error;
  }
}

/** The extension's entry: activation starts a session, and each change of the runtime replaces it. */
export function createLoader(options: Startup["options"]) {
  const exports: Startup["exports"] = {};

  let running:
    | {
        start: Start;
        session: Session;
      }
    | undefined;
  /** One replacement at a time. */
  let replacing: Promise<void> = Promise.resolve();
  const loader: Loader = {
    async activate(context) {
      const startup: Startup = {
        options,
        context,
        exports,
        replace(change) {
          replacing = replacing.then(() => replaceNow(change));
        }
      };

      async function replaceNow(change: Change) {
        if (!running) {
          return;
        }

        const { start, session } = running;
        let next;
        try {
          next = await requireStartAnew();
        } catch (error) {
          const said = error instanceof Error ? (error.stack ?? error) : error;
          session.log(`Could not apply the changed loader\n${said}`);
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
      const start = await loadWhenHandlesAllow({ load: requireStart });
      running = {
        start,
        session: await start(startup)
      };
      return exports.api;
    },
    async deactivate() {
      await replacing;
      const stopping = running;
      running = undefined;
      await stopping?.session.stop();
    }
  };
  return loader;
}
