// A running `vscode-hot` as both extension hosts talk to it: code asked for and answered, files compiled for it, and
// its commands handed on

import type { Log } from "#runtime/host/log.ts";
import { compileModule } from "#runtime/native/modules/compile.ts";
import type { startPluginSidecar } from "#runtime/native/plugins/link.ts";
import { runnableCopy } from "#runtime/native/runnable-copy.ts";

import { createServerMessageSchema, MESSAGE } from "./protocol.ts";
import type { ServerMessage } from "./protocol.ts";
import type { Zod } from "./protocol.ts";
import { startServer } from "./server-link.ts";

/** A server message that asks the runtime to do something. */
export type Command = Extract<ServerMessage, { type: typeof MESSAGE.UPDATE | typeof MESSAGE.RESTART }>;

interface ServerSessionParts {
  /** The server's executable. */
  binary: string;
  /** Its command line. */
  args: string[];
  /** The extension folder. */
  root: string;
  /** vscode-svelte's folder, whose Vite compiles what no plugin does. */
  packageFolder: string;
  /** Checks what the server sends. */
  z: Zod;
  /**
   * The
   * host config's plugins, which compile first.
   */
  plugins: Awaited<ReturnType<typeof startPluginSidecar>> | undefined;
  /** Writes what the server and this say. */
  log: Log;
  /** Called once the server serves, with its entry module. */
  onStart: (entry: string) => Promise<void>;
  /** Applies an edit; the server holds further ones meanwhile. */
  onCommand: (command: Command) => Promise<void>;
  /** Called once the extension's settings differ. */
  onSettingsChanged: () => void;
  /** The server ended without being asked to. */
  onLost: (reason: Error) => void;
}

/** Runs the server for a session and answers its commands. */
export function createServerSession(parts: ServerSessionParts) {
  const { binary, args, root, packageFolder, z, plugins, log, onStart, onCommand, onSettingsChanged, onLost } = parts;
  const schema = createServerMessageSchema(z);

  const fetches: Map<number, PromiseWithResolvers<string>> = new Map();
  let fetchCount = 0;

  let lost: Error | undefined;
  /** Of the compiles since the last command: whether a plugin's hook took each change on itself. */
  let handled: boolean[] = [];

  function fetchCode(id: string) {
    if (lost) {
      return Promise.reject(lost);
    }

    fetchCount += 1;

    const pending: PromiseWithResolvers<string> = Promise.withResolvers();
    fetches.set(fetchCount, pending);
    link.send({
      type: MESSAGE.FETCH,
      requestId: fetchCount,
      id
    });
    return pending.promise;
  }

  async function compile({ requestId, id, source }: { requestId: number; id: string; source: string }) {
    let inputs: string[] = [];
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

  function receive(json: unknown) {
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
    /** A running module accepts its own updates, or those of `dependency`. */
    accepts: (accepted: { id: string; dependency: string | null }) =>
      link.send({
        type: MESSAGE.ACCEPTS,
        ...accepted
      }),
    /** A module gives up on its own update. */
    invalidate: (id: string) =>
      link.send({
        type: MESSAGE.INVALIDATE,
        id
      }),
    close: () => link.close()
  };
}
