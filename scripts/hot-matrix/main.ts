// `bun run matrix [--only <pattern>] [--out <file>]`: builds the runner and the dev loop, then runs the matrix with
// every window of it on a private desktop, where none shows or takes the focus
import { spawnSync } from "node:child_process";
import path from "node:path";

const REPOSITORY = path.resolve(import.meta.dirname, "..", "..");
const RUNNER = path.join(import.meta.dirname, "runner");

function step({ command, args, cwd }: { command: string; args: string[]; cwd: string }) {
  const { status } = spawnSync(command, args, {
    cwd,
    stdio: "inherit"
  });
  if (status !== 0) {
    process.exit(status ?? 1);
  }
}

if (process.platform !== "win32") {
  throw new Error("The matrix needs Windows: it hides VS Code's windows on a desktop of their own");
}

step({
  command: "cargo",
  args: ["build", "--release", "--manifest-path", "tooling/Cargo.toml", "--target-dir", "tooling/target"],
  cwd: REPOSITORY
});
step({
  command: "cargo",
  args: ["build", "--release"],
  cwd: RUNNER
});
step({
  command: path.join(RUNNER, "target", "release", "vscode-matrix-runner.exe"),
  args: [process.execPath, path.join(import.meta.dirname, "suite.ts"), ...process.argv.slice(2)],
  cwd: REPOSITORY
});
