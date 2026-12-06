// The real dev loop under test, with what it says
import { spawn } from "node:child_process";

import { Binary, serverBinaryPath } from "#shared/native/native-binary.ts";

const BINARY = serverBinaryPath({ name: Binary.DEV });

/** Runs `vscode-dev` in the extension folder `root`, installing into `extensions`. */
export function develop({ root, extensions, args = [] }: { root: string; extensions: string; args?: string[] }) {
  const child = spawn(BINARY, ["--extensions-dir", extensions, ...args], { cwd: root });
  const output: string[] = [];
  child.stdout.on("data", chunk => output.push(String(chunk)));
  child.stderr.on("data", chunk => output.push(String(chunk)));
  return {
    child,
    said: () => output.join("")
  };
}
