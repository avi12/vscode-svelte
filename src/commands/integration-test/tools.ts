// The test runners an extension installs itself, run with this Node
import { spawn } from "node:child_process";

/** One run of a tool's script. */
interface ToolRun {
  root: string;
  script: string;
  args: readonly string[];
}

/** Runs the script in the extension folder, and answers its exit code. */
export function runTool({ root, script, args }: ToolRun) {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const child = spawn(process.execPath, [script, ...args], {
    cwd: root,
    stdio: "inherit",
    // A terminal of VS Code sets it, which would start the test instance as plain Node
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: undefined
    }
  });
  child.on("error", reject);
  child.on("exit", code => resolve(code ?? 1));
  return promise;
}
