// @ts-check
// The `vscode-hot` process and its pipes: one JSON message per line each way
"use strict";
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { SETTINGS_CHANGED } = require("./protocol.cjs");

/** @typedef {import("./protocol.cjs").ServerMessage} ServerMessage */
/** @typedef {import("../../host/log.cjs").Log} Log */

/**
 * @typedef {object} ServerLinkParts
 * @property {string} binary The server's executable.
 * @property {string[]} args Its command line.
 * @property {string} cwd The project it serves.
 * @property {(json: unknown) => void} receive Takes each message.
 * @property {(reason: Error) => void} onLost The server ended without being asked to.
 * @property {Log} log Takes what the server logs.
 * @property {() => void} onSettingsChanged Called once the extension's settings differ.
 */

/** @param {ServerLinkParts} parts */
function startServer({ binary, args, cwd, receive, onLost, log, onSettingsChanged }) {
  const child = spawn(binary, args, {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });
  let isClosing = false;
  const ended = new Promise(resolve => {
    child.once("close", resolve);
  });

  createInterface({ input: child.stdout }).on("line", line => {
    try {
      receive(JSON.parse(line));
    } catch (error) {
      log(`Unreadable message of vscode-hot: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  createInterface({ input: child.stderr }).on("line", line => {
    if (line === SETTINGS_CHANGED) {
      onSettingsChanged();
      return;
    }

    log(line);
  });
  // A write after the server has gone fails here; its end is what gets reported
  child.stdin.on("error", () => {});
  child.on("error", error => onLost(new Error(`vscode-hot did not start: ${error.message}`)));
  child.on("exit", code => {
    if (!isClosing) {
      onLost(new Error(`vscode-hot stopped (exit ${code}): edits no longer apply`));
    }
  });

  return {
    /** @param {object} message */
    send(message) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    /** The end of its input is what ends the server. */
    async close() {
      isClosing = true;
      child.stdin.end();
      await ended;
    }
  };
}

module.exports = { startServer };
