// The script of `runtime.setUninstallURL`, written to `out/` when the extension's `vscode:uninstall` script names it
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { UNINSTALL_SCRIPT, UNINSTALL_SCRIPT_FILE } from "#web/chrome/runtime/uninstall-script.ts";

const OUT_FOLDER = "out";
const UNINSTALL_HOOK = "vscode:uninstall";
const manifest = z.looseObject({ scripts: z.record(z.string(), z.string()).default({}) });

/**
 * Writes `out/uninstall-url.cjs` when `package.json` runs it as `vscode:uninstall`.
 *
 * @returns The file written, or `undefined` when the extension does not ask for it
 * @example
 *   writeUninstallScript(root);
 */
export function writeUninstallScript(root: string) {
  const { scripts } = manifest.parse(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")));
  if (!scripts[UNINSTALL_HOOK]?.includes(UNINSTALL_SCRIPT_FILE)) {
    return undefined;
  }

  const file = path.join(root, OUT_FOLDER, UNINSTALL_SCRIPT_FILE);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, UNINSTALL_SCRIPT);
  return file;
}
