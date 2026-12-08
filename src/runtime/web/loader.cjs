// @ts-check
// The extension's entry in `dev --web`, and the one part of the web runtime whose edit waits for a window reload. It
// runs the runtime the bridge bundles, and on an edit of it hands what runs over to the session of the new bundle
"use strict";
const vscode = require("vscode");
const { ROUTE } = require("./protocol.cjs");

const OUTPUT_CHANNEL_NAME = "vscode-svelte";

/**
 * @typedef {object} Startup
 * @property {string} url The bridge's address, with its secret path
 * @property {import("../host/generations.cjs").ExtensionContext} context The one VS Code activated the extension with
 * @property {import("../swap/public-api.cjs").ApiSlot} exports Where the extension's `exports` live
 * @property {(message: string) => void} log Writes to the output channel
 * @property {(modules: string[]) => void} replace Hands over to the session of the runtime as the bridge has it now
 * @property {unknown} [handed] What the previous session left running
 */
/**
 * @typedef {object} Session
 * @property {() => Promise<void>} stop Ends everything
 * @property {(modules: string[]) => Promise<unknown>} release Ends this session's code, leaving running what the
 *   change does not touch, which it returns
 */
/** @typedef {(startup: Startup) => Promise<Session>} Start */

/** The `start` of the runtime's bundle as it is now. @param {string} url @returns {Promise<Start>} */
async function fetchStart(url) {
  const response = await fetch(`${url}/${ROUTE.RUNTIME}`);
  if (!response.ok) {
    throw new Error(`The dev bridge answered ${response.status} to ${ROUTE.RUNTIME}`);
  }

  /** @type {import("./protocol.cjs").CodeAnswer} */
  const answer = await response.json();
  if ("error" in answer) {
    throw new Error(answer.error);
  }

  const made = {
    exports: /** @type {{ start?: Start }} */ ({})
  };
  new Function("module", "exports", "require", answer.code)(made, made.exports, () => vscode);
  return /** @type {Start} */ (made.exports.start);
}

/**
 * The extension's entry, which `dev --web` writes to the manifest's `browser`.
 * @param {{ url: string }} options
 */
function createWebLoader({ url }) {
  /** @type {{ start: Start, session: Session } | undefined} */
  let running;
  /** One replacement at a time. @type {Promise<void>} */
  let replacing = Promise.resolve();
  return {
    /** @param {Startup["context"]} context */
    async activate(context) {
      const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME, { log: true });
      context.subscriptions.push(output);
      /** @type {Startup} */
      const startup = {
        url,
        context,
        exports: {},
        log: message => output.info(message),
        replace(modules) {
          replacing = replacing.then(() => replaceNow(modules));
        }
      };
      /** @param {string[]} modules */
      async function replaceNow(modules) {
        if (!running) {
          return;
        }

        const { start, session } = running;
        let next;
        try {
          next = await fetchStart(url);
        } catch (error) {
          startup.log(`Could not apply the changed web runtime\n${Object(error).stack ?? error}`);
          // The running session stopped following only if released, so it starts to again
          const handed = await session.release([]);
          running = {
            start,
            session: await start({
              ...startup,
              handed
            })
          };
          return;
        }

        const handed = await session.release(modules);
        try {
          running = {
            start: next,
            session: await next({
              ...startup,
              handed
            })
          };
        } catch (error) {
          startup.log(`Could not apply the changed web runtime\n${Object(error).stack ?? error}`);
          running = {
            start,
            session: await start({
              ...startup,
              handed
            })
          };
        }
      }
      try {
        const start = await fetchStart(url);
        running = {
          start,
          session: await start(startup)
        };
      } catch (error) {
        startup.log(
          `Could not start; run \`vscode-svelte dev --web\`, then reload the window\n${Object(error).stack ?? error}`
        );
        throw error;
      }

      return startup.exports.api;
    },
    async deactivate() {
      await replacing;
      await running?.session.stop();
    }
  };
}

module.exports = { createWebLoader };
