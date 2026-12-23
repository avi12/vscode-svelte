// One `vscode-relay` process and its pipes

import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import type { Log } from "#runtime/host/log.ts";
import { onEachLine } from "#runtime/shared/lines.ts";

import { attempt, fail, ok, RelayFailure } from "./failure.ts";
import type { RelayReason } from "./failure.ts";
import { RelayEvent } from "./protocol.ts";
import type { Answer } from "./protocol.ts";

/** The connection that `createConnection` makes. */
export type Connection = ReturnType<typeof createConnection>;

interface ConnectionParts {
  /** The relay's runnable executable. */
  program: string;
  /** Reads its lines. */
  schema: { parse(line: string): Answer };
  /** Writes to the output channel. */
  log: Log;
  /** The process ended without being asked to. */
  onLost: () => void;
}

/** A connection to the relay program, started at its first request. */
export function createConnection({ program, schema, log, onLost }: ConnectionParts) {
  // Not in the extension's folder, which a running process would keep Windows from renaming
  const child = spawn(program, [], {
    cwd: tmpdir(),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });
  /** What takes the answers of each request still in hand. */
  const listeners: Map<number, (answer: Answer) => void> = new Map();
  let isClosing = false;
  let isLost = false;
  const ended = new Promise(resolve => {
    child.once("close", resolve);
  });

  /** Fails every request still in hand. */
  function failAll({ reason, message }: { reason: RelayReason; message: string }) {
    for (const [id, listener] of listeners) {
      listener({
        type: RelayEvent.ERROR,
        id,
        message,
        reason
      });
    }
    listeners.clear();
  }

  function lose(lost: { reason: RelayReason; message: string }) {
    if (isClosing || isLost) {
      return;
    }

    isLost = true;
    log(lost.message);
    onLost();
    failAll(lost);
  }

  onEachLine({
    input: child.stdout,
    onLine(line) {
      const read = attempt({
        run: () => schema.parse(line),
        reason: RelayFailure.UNREADABLE_ANSWER
      });
      if (!read.ok) {
        // The line is not logged: it may hold a response. Nor does it say whose it is, so no request waits for it forever
        const message = "An answer of vscode-relay could not be read";
        log(message);
        failAll({
          reason: RelayFailure.UNREADABLE_ANSWER,
          message
        });
        return;
      }

      listeners.get(read.value.id)?.(read.value);
    }
  });
  onEachLine({
    input: child.stderr,
    onLine: log
  });
  // A write after the process has gone fails here; its end is what gets reported
  child.stdin.on("error", () => {});
  child.on("error", error =>
    lose({
      reason: RelayFailure.START_FAILED,
      message: `vscode-relay did not start: ${error.message}`
    })
  );
  child.on("exit", code =>
    lose({
      reason: RelayFailure.PIPE_CLOSED,
      message: `vscode-relay stopped (exit ${code})`
    })
  );

  return {
    program,
    /** Whether no request waits for anything of it. */
    isIdle: () => listeners.size === 0,
    /** Whether the message went out; a closed pipe is a failure, not a throw. */
    send({ command, fields }: { command: string; fields: object }) {
      if (isLost || isClosing || !child.stdin.writable) {
        return fail({
          reason: RelayFailure.PIPE_CLOSED,
          message: "vscode-relay is not taking requests"
        });
      }

      child.stdin.write(`${JSON.stringify({ [command]: fields })}\n`);
      return ok(undefined);
    },
    listen({ id, listener }: { id: number; listener: (answer: Answer) => void }) {
      listeners.set(id, listener);
    },
    forget(id: number) {
      listeners.delete(id);
    },
    /** The end of its input is what ends the relay. */
    async close() {
      isClosing = true;
      child.stdin.end();
      await ended;
      failAll({
        reason: RelayFailure.PIPE_CLOSED,
        message: "vscode-relay closed with the extension"
      });
    }
  };
}
