// The installed extension's entry, and the one runtime module whose edit waits for a window reload. It only loads the
// session, and on an edit of the others hands what runs over to the session of the modules as they are on disk now

import path from "node:path";

import type { Startup } from "./host/session.ts";
import type { Change } from "./host/session.ts";
import type { Session } from "./host/session.ts";
import type { start as sessionStart } from "./host/session.ts";

const SESSION = path.join(__dirname, "host", "session.cjs");

type Start = typeof sessionStart;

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

/** The extension's entry: activation starts a session, and each change of the runtime replaces it. */
export function createLoader(options: Startup["options"]): {
  activate(context: Startup["context"]): Promise<unknown>;
  deactivate(): Promise<void>;
} {
  const exports: Startup["exports"] = {};

  let running:
    | {
        start: Start;
        session: Session;
      }
    | undefined;
  /** One replacement at a time. */
  let replacing: Promise<void> = Promise.resolve();
  return {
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
      return exports.api;
    },
    async deactivate() {
      await replacing;
      const stopping = running;
      running = undefined;
      await stopping?.session.stop();
    }
  };
}
