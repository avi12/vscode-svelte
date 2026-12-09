// @ts-check
// A running `vscode-hot` as both extension hosts talk to it: code asked for and answered, files compiled for it, and
// its commands handed on
"use strict";
const { compileModule } = require("../modules/compile.cjs");
const { createServerMessageSchema, MESSAGE } = require("./protocol.cjs");
const { runnableCopy } = require("../runnable-copy.cjs");
const { startServer } = require("./server-link.cjs");

/** @typedef {import("./protocol.cjs").ServerMessage} ServerMessage */
/** @typedef {Extract<ServerMessage, { type: typeof MESSAGE.UPDATE | typeof MESSAGE.RESTART }>} Command */
/** @typedef {ReturnType<typeof createServerSession>} ServerSession */

/**
 * @typedef {object} ServerSessionParts
 * @property {string} binary The server's executable.
 * @property {string[]} args Its command line.
 * @property {string} root The extension folder.
 * @property {string} packageFolder vscode-svelte's folder, whose Vite compiles what no plugin does.
 * @property {import("./protocol.cjs").Zod} z Checks what the server sends.
 * @property {Awaited<ReturnType<typeof import("../plugins/link.cjs").startPluginSidecar>> | undefined} plugins The
 *   host config's plugins, which compile first.
 * @property {import("../../host/log.cjs").Log} log Writes what the server and this say.
 * @property {(entry: string) => Promise<void>} onStart Called once the server serves, with its entry module.
 * @property {(command: Command) => Promise<void>} onCommand Applies an edit; the server holds further ones meanwhile.
 * @property {() => void} onSettingsChanged Called once the extension's settings differ.
 * @property {(reason: Error) => void} onLost The server ended without being asked to.
 */

/** @param {ServerSessionParts} parts */
function createServerSession(parts) {
  const { binary, args, root, packageFolder, z, plugins, log, onStart, onCommand, onSettingsChanged, onLost } = parts;
  const schema = createServerMessageSchema(z);
  /** @type {Map<number, PromiseWithResolvers<string>>} */
  const fetches = new Map();
  let fetchCount = 0;
  /** @type {Error | undefined} */
  let lost;
  /** Of the compiles since the last command: whether a plugin's hook took each change on itself. @type {boolean[]} */
  let handled = [];

  /** @param {string} id */
  function fetchCode(id) {
    if (lost) {
      return Promise.reject(lost);
    }

    fetchCount += 1;
    /** @type {PromiseWithResolvers<string>} */
    const pending = Promise.withResolvers();
    fetches.set(fetchCount, pending);
    link.send({
      type: MESSAGE.FETCH,
      requestId: fetchCount,
      id
    });
    return pending.promise;
  }

  /** @param {{ requestId: number, id: string, source: string }} request */
  async function compile({ requestId, id, source }) {
    /** @type {string[]} */
    let inputs = [];
    try {
      const made = await plugins?.compile({
        id,
        source
      });
      inputs = made?.inputs ?? [];
      handled.push(made?.isHandled === true);

      if (made?.error !== undefined) {
        throw new Error(made.error);
      }

      link.send({
        type: MESSAGE.COMPILED,
        requestId,
        code:
          made?.code ??
          (await compileModule({
            id,
            source,
            packageFolder
          })),
        inputs
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      link.send({
        type: MESSAGE.COMPILE_FAILED,
        requestId,
        message,
        inputs
      });
    }
  }

  /** Whether the plugins took on every change of the command that came, so nothing runs again for it. */
  function takeHandled() {
    const isHandled = handled.length > 0 && handled.every(Boolean);
    handled = [];
    return isHandled;
  }

  function applied() {
    link.send({
      type: MESSAGE.APPLIED,
      isOk: true
    });
  }

  /** @param {unknown} json */
  function receive(json) {
    const message = schema.parse(json);
    switch (message.type) {
      case MESSAGE.MODULE:
        fetches.get(message.requestId)?.resolve(message.code);
        fetches.delete(message.requestId);
        break;
      case MESSAGE.FAILED:
        fetches.get(message.requestId)?.reject(new Error(message.message));
        fetches.delete(message.requestId);
        break;
      case MESSAGE.COMPILE:
        compile(message).catch(error => log(String(error)));
        break;
      case MESSAGE.START:
        handled = [];
        onStart(message.entry)
          .then(applied)
          .catch(error => log(String(error)));
        break;
      default:
        (takeHandled() ? Promise.resolve() : onCommand(message)).then(applied).catch(error => log(String(error)));
    }
  }

  const link = startServer({
    binary: runnableCopy({ binary }),
    args,
    cwd: root,
    receive,
    log,
    onSettingsChanged,
    onLost(reason) {
      lost = reason;
      log(reason.message);
      onLost(reason);
      for (const pending of fetches.values()) {
        pending.reject(reason);
      }
      fetches.clear();
    }
  });

  return {
    fetchCode,
    /**
     * A running module accepts its own updates, or those of `dependency`.
     * @param {{ id: string, dependency: string | null }} accepted
     */
    accepts: accepted =>
      link.send({
        type: MESSAGE.ACCEPTS,
        ...accepted
      }),
    /** A module gives up on its own update. @param {string} id */
    invalidate: id =>
      link.send({
        type: MESSAGE.INVALIDATE,
        id
      }),
    close: () => link.close()
  };
}

module.exports = { createServerSession };
