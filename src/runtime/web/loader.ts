// The extension's entry in `dev --web`, and the one part of the web runtime whose edit waits for a window reload. It
// runs the runtime the bridge bundles, and on an edit of it hands what runs over to the session of the new bundle

import * as vscode from "vscode";

import type { ExtensionContext } from "#runtime/host/generations.ts";
import { describeError } from "#runtime/host/log.ts";
import type { ApiSlot } from "#runtime/swap/public-api.ts";

import { ROUTE } from "./protocol.ts";
import type { CodeAnswer } from "./protocol.ts";

const OUTPUT_CHANNEL_NAME = "vscode-svelte";

/** What the loader hands to a session that starts. */
export interface Startup {
  /** The bridge's address, with its secret path */
  url: string;
  /** The one VS Code activated the extension with */
  context: ExtensionContext;
  /** Where the extension's `exports` live */
  exports: ApiSlot;
  /** Writes to the output channel */
  log: (message: string) => void;
  /** Hands over to the session of the runtime as the bridge has it now */
  replace: (modules: string[]) => void;
  /** What the previous session left running */
  handed?: unknown;
}
/** A running session of the web host. */
export interface Session {
  /** Ends everything */
  stop: () => Promise<void>;
  /**
   * Ends this session's code, leaving running what the
   * change does not touch, which it returns
   */
  release: (modules: string[]) => Promise<unknown>;
}
type Start = (startup: Startup) => Promise<Session>;

// Checked here rather than with zod, which only the session this answers brings along
function isStart(value: unknown): value is Start {
  return typeof value === "function";
}

/** The `start` of the runtime's bundle as it is now. */
async function fetchStart(url: string) {
  const response = await fetch(`${url}/${ROUTE.RUNTIME}`);
  if (!response.ok) {
    throw new Error(`The dev bridge answered ${response.status} to ${ROUTE.RUNTIME}`);
  }

  const answer: CodeAnswer = await response.json();
  if ("error" in answer) {
    throw new Error(answer.error);
  }

  const made: {
    exports: { start?: unknown };
  } = {
    exports: {}
  };
  new Function("module", "exports", "require", answer.code)(made, made.exports, () => vscode);
  const { start } = made.exports;
  if (!isStart(start)) {
    throw new Error("The web runtime's bundle exports no `start`");
  }

  return start;
}

/** The extension's entry, which `dev --web` writes to the manifest's `browser`. */
export function createWebLoader({ url }: { url: string }) {
  let running:
    | {
        start: Start;
        session: Session;
      }
    | undefined;
  /** One replacement at a time. */
  let replacing: Promise<void> = Promise.resolve();
  return {
    async activate(context: Startup["context"]) {
      const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME, { log: true });
      context.subscriptions.push(output);

      const startup: Startup = {
        url,
        context,
        exports: {},
        log: message => output.info(message),
        replace(modules) {
          replacing = replacing.then(() => replaceNow(modules));
        }
      };

      async function replaceNow(modules: string[]) {
        if (!running) {
          return;
        }

        const { start, session } = running;
        let next;
        try {
          next = await fetchStart(url);
        } catch (error) {
          startup.log(`Could not apply the changed web runtime\n${describeError(error)}`);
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
          startup.log(`Could not apply the changed web runtime\n${describeError(error)}`);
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
          `Could not start; run \`vscode-svelte dev --web\`, then reload the window\n${describeError(error)}`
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
