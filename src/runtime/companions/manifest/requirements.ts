// What a changed manifest asks of the window: the extensions it newly depends on or packs are installed with VS Code's
// own command, which adds them live, and an `engines.vscode` the running VS Code does not meet is said

import type * as vscodeTypes from "vscode";

import { messageOf } from "#runtime/shared/zod/errors.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";

const INSTALL_COMMAND = "workbench.extensions.installExtension";
/** The first version a range such as `^1.90.0` or `>=1.90.0` names. */
const VERSION = /(\d+)\.(\d+)(?:\.(\d+))?/u;

function parts(text: string) {
  const [, major = "0", minor = "0", patch = "0"] = VERSION.exec(text) ?? [];
  return [Number(major), Number(minor), Number(patch)];
}

/** Whether `version` is older than the lowest one `range` takes. */
function isTooOld({ range, version }: { range: string; version: string }) {
  if (!VERSION.test(range)) {
    return false;
  }

  const wanted = parts(range);
  const running = parts(version);
  const first = wanted.findIndex((part, index) => part !== running[index]);
  return first !== -1 && Number(running[first]) < Number(wanted[first]);
}

function ids(list: unknown) {
  return Array.isArray(list) ? list.filter(id => typeof id === "string") : [];
}

/** Installs the extensions a manifest depends on. */
export function createRequirements({ vscode, log }: { vscode: typeof vscodeTypes; log: (message: string) => void }) {
  /** The pack as first seen: a member the user removed is not installed again. */
  let packed: Set<string> | undefined;
  /** Asked once each, whatever came of it. */
  const tried = new Set();
  let warned = "";

  /** Installs one extension by its id. */
  async function install(id: string) {
    tried.add(id);
    try {
      await vscode.commands.executeCommand(INSTALL_COMMAND, id);
      log(`Installed ${id}, which the manifest now names`);
      return true;
    } catch (error) {
      log(`Could not install ${id}, which the manifest names: ${messageOf(error)}`);
      return false;
    }
  }

  function isMissing(id: string) {
    return !tried.has(id) && vscode.extensions.getExtension(id) === undefined;
  }

  /**
   * Installs whatever the manifest requires and is missing.
   *
   * @param manifest - The source's entries
   * @returns whether a dependency was added, which the running code may now use
   */
  return async function meet(manifest: Record<string, unknown>) {
    const range = String(membersOf(manifest["engines"])["vscode"] ?? "");
    const isUnmet =
      range !== warned &&
      isTooOld({
        range,
        version: vscode.version ?? range
      });
    if (isUnmet) {
      warned = range;
      log(`engines.vscode asks for ${range}, and this is VS Code ${vscode.version}`);
    }

    const pack = ids(manifest["extensionPack"]);
    const newlyPacked = packed ? pack.filter(id => !packed?.has(id)) : [];
    packed = new Set([...(packed ?? []), ...pack]);

    let isDependencyAdded = false;
    for (const id of ids(manifest["extensionDependencies"]).filter(isMissing)) {
      if (!(await install(id))) {
        continue;
      }

      isDependencyAdded = true;
      try {
        await vscode.extensions.getExtension(id)?.activate();
      } catch (error) {
        log(`Could not activate ${id}: ${messageOf(error)}`);
      }
    }
    for (const id of newlyPacked.filter(isMissing)) {
      await install(id);
    }
    return isDependencyAdded;
  };
}
