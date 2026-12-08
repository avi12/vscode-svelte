// The test runners an extension installs itself, run with this Node
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

/** A test runner's package and the command it installs. */
export const TestTool = {
  /** Runs what `.vscode-test.*` configures. */
  CLI: {
    packageName: "@vscode/test-cli",
    command: "vscode-test"
  },
  /** Runs tests in a web extension host. */
  WEB: {
    packageName: "@vscode/test-web",
    command: "vscode-test-web"
  }
} as const;

const manifestSchema = z.object({ bin: z.union([z.string(), z.record(z.string(), z.string())]) });

/**
 * The script of the tool's command, looked up as Node does from the extension folder.
 *
 * @throws {Error} When the extension has not installed the package.
 */
export function toolScript({ root, tool }: { root: string; tool: (typeof TestTool)[keyof typeof TestTool] }) {
  const { packageName, command } = tool;
  for (let folder = path.resolve(root); ; folder = path.dirname(folder)) {
    const installed = path.join(folder, "node_modules", packageName);
    const manifest = path.join(installed, "package.json");
    if (existsSync(manifest)) {
      const { bin } = manifestSchema.parse(JSON.parse(readFileSync(manifest, "utf8")));
      return path.join(installed, z.string().parse(typeof bin === "string" ? bin : bin[command]));
    }

    if (path.dirname(folder) === folder) {
      throw new Error(`${packageName} is not installed: bun add --dev ${packageName}`);
    }
  }
}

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
