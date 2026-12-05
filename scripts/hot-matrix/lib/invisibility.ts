// Proves that nothing the matrix started shows a window on the user's desktop, before anything else runs
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import * as z from "zod";

const run = promisify(execFile);
/** The desktop Windows shows and takes input on. */
const INPUT_DESKTOP = "Default";
/** The runner names its desktop so, after its own process id. Must match `private-desktop`. */
const PRIVATE_PREFIX = "ext-dev-server-";
const WINDOWS_SCRIPT = path.resolve(import.meta.dirname, "..", "windows.ps1");

const windowsSchema = z.array(
  z.object({
    desktop: z.string(),
    pid: z.number(),
    title: z.string()
  })
);

/** The arguments of `windows.ps1`, which tells the windows of the process `root` and of those it started. */
function windowsScript({ desktops, root }: { desktops: string[]; root: number }) {
  const script = ["-File", WINDOWS_SCRIPT, "-Names", desktops.join(), "-Root", String(root)];
  return ["-NoProfile", "-NonInteractive", ...script];
}

/**
 * Checks that the windows of the process `root` and its children are on the runner's private desktop, and none on the
 * input desktop.
 *
 * @throws {Error} When one is on the input desktop, or none is on the private one, so nothing was proven.
 */
export async function assertInvisible({ root, runner }: { root: number; runner: number }) {
  const desktop = `${PRIVATE_PREFIX}${runner}`;
  const args = windowsScript({
    desktops: [INPUT_DESKTOP, desktop],
    root
  });
  const { stdout } = await run("pwsh", args, { windowsHide: true });
  const owned = windowsSchema.parse(JSON.parse(stdout));
  const shown = owned.filter(window => window.desktop === INPUT_DESKTOP);
  if (shown.length > 0) {
    throw new Error(`A window shows on the user's desktop: ${JSON.stringify(shown)}`);
  }

  if (owned.length === 0) {
    throw new Error(`No window of process ${root} was found on ${desktop}, so invisibility is not proven`);
  }

  return owned.length;
}

/**
 * Watches the input desktop for as long as the run lasts, and calls `onShown` with any window of the runner's
 * processes that shows there, or when the watch ends, since nothing proves invisibility without it.
 */
export function watchInvisibility({ runner, onShown }: { runner: number; onShown: (seen: string) => void }) {
  const args = windowsScript({
    desktops: [INPUT_DESKTOP],
    root: runner
  });
  const child = spawn("pwsh", [...args, "-Watch"], { windowsHide: true });
  const output: string[] = [];
  child.stdout.on("data", chunk => output.push(String(chunk)));
  child.on("exit", () => onShown(output.join("")));
  return {
    stop() {
      child.removeAllListeners("exit");
      child.kill();
    }
  };
}
