// The `vscode-hot` process and its pipes: one JSON message per line each way

import { spawn } from "node:child_process";

import type { Log } from "#runtime/host/log.ts";
import { onEachLine } from "#runtime/shared/lines.ts";

import { SETTINGS_CHANGED } from "./protocol.ts";

interface ServerLinkParts {
  /** The server's executable. */
  binary: string;
  /** Its command line. */
  args: string[];
  /** The project it serves. */
  cwd: string;
  /** Takes each message. */
  receive: (json: unknown) => void;
  /** A message came that is no JSON, or that `receive` threw at: whoever waits for it would wait forever. */
  onUnreadable: (reason: Error) => void;
  /** The server ended without being asked to. */
  onLost: (reason: Error) => void;
  /** Takes what the server logs. */
  log: Log;
  /** Called once the extension's settings differ. */
  onSettingsChanged: () => void;
}

/** Starts the server process and carries messages to and from it. */
export function startServer(parts: ServerLinkParts) {
  const { binary, args, cwd, receive, onUnreadable, onLost, log, onSettingsChanged } = parts;
  const child = spawn(binary, args, {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });
  let isClosing = false;
  /** A server that never spoke was most likely refused, or refused what it was given. */
  let hasSpoken = false;
  const ended = new Promise(resolve => {
    child.once("close", resolve);
  });

  onEachLine({
    input: child.stdout,
    onLine(line) {
      hasSpoken = true;
      try {
        receive(JSON.parse(line));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        onUnreadable(new Error(`Unreadable message of vscode-hot: ${reason}`));
      }
    }
  });
  onEachLine({
    input: child.stderr,
    onLine(line) {
      if (line === SETTINGS_CHANGED) {
        onSettingsChanged();
        return;
      }

      log(line);
    }
  });
  // A write after the server has gone fails here; its end is what gets reported
  child.stdin.on("error", () => {});
  child.on("error", error => onLost(new Error(`vscode-hot did not start: ${error.message}`)));
  child.on("exit", code => {
    if (!isClosing) {
      const hint = hasSpoken ? "" : `. If ${binary} is older than this loader, build or install it anew`;
      onLost(new Error(`vscode-hot stopped (exit ${code}): edits no longer apply${hint}`));
    }
  });

  return {
    send(message: object) {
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
