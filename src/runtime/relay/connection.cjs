// @ts-check
// One `vscode-relay` process and its pipes
"use strict";
const { spawn } = require("node:child_process");
const { tmpdir } = require("node:os");
const { createInterface } = require("node:readline");
const { RelayEvent } = require("./protocol.cjs");

/** @typedef {import("./protocol.cjs").Answer} Answer */
/** @typedef {ReturnType<typeof createConnection>} Connection */

/**
 * @typedef {object} ConnectionParts
 * @property {string} program The relay's runnable executable.
 * @property {{ parse(line: string): Answer }} schema Reads its lines.
 * @property {import("../host/log.cjs").Log} log Writes to the output channel.
 * @property {() => void} onLost The process ended without being asked to.
 */

/** @param {ConnectionParts} parts */
function createConnection({ program, schema, log, onLost }) {
  // Not in the extension's folder, which a running process would keep Windows from renaming
  const child = spawn(program, [], {
    cwd: tmpdir(),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });
  /** What takes the answers of each request still in hand. @type {Map<number, (answer: Answer) => void>} */
  const listeners = new Map();
  let isClosing = false;
  let isLost = false;
  const ended = new Promise(resolve => {
    child.once("close", resolve);
  });

  /** Fails every request still in hand. @param {string} reason */
  function failAll(reason) {
    for (const [id, listener] of listeners) {
      listener({
        type: RelayEvent.ERROR,
        id,
        message: reason
      });
    }
    listeners.clear();
  }

  /** @param {string} reason */
  function lose(reason) {
    if (isClosing || isLost) {
      return;
    }

    isLost = true;
    log(reason);
    onLost();
    failAll(reason);
  }

  createInterface({ input: child.stdout }).on("line", line => {
    try {
      const answer = schema.parse(line);
      listeners.get(answer.id)?.(answer);
    } catch {
      // The line is not logged: it may hold a response
      log("An answer of vscode-relay could not be read");
    }
  });
  createInterface({ input: child.stderr }).on("line", log);
  // A write after the process has gone fails here; its end is what gets reported
  child.stdin.on("error", () => {});
  child.on("error", error => lose(`vscode-relay did not start: ${error.message}`));
  child.on("exit", code => lose(`vscode-relay stopped (exit ${code})`));

  return {
    program,
    /** Whether no request waits for anything of it. */
    isIdle: () => listeners.size === 0,
    /** @param {{ command: string, fields: object }} message */
    send({ command, fields }) {
      child.stdin.write(`${JSON.stringify({ [command]: fields })}\n`);
    },
    /** @param {{ id: number, listener: (answer: Answer) => void }} parts */
    listen({ id, listener }) {
      listeners.set(id, listener);
    },
    /** @param {number} id */
    forget(id) {
      listeners.delete(id);
    },
    /** The end of its input is what ends the relay. */
    async close() {
      isClosing = true;
      child.stdin.end();
      await ended;
      failAll("vscode-relay closed with the extension");
    }
  };
}

module.exports = { createConnection };
