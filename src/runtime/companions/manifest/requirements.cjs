// @ts-check
// What a changed manifest asks of the window: the extensions it newly depends on or packs are installed with VS Code's
// own command, which adds them live, and an `engines.vscode` the running VS Code does not meet is said
"use strict";

const INSTALL_COMMAND = "workbench.extensions.installExtension";
/** The first version a range such as `^1.90.0` or `>=1.90.0` names. */
const VERSION = /(\d+)\.(\d+)(?:\.(\d+))?/u;

/** @param {string} text */
function parts(text) {
  const [, major = "0", minor = "0", patch = "0"] = VERSION.exec(text) ?? [];
  return [Number(major), Number(minor), Number(patch)];
}

/** Whether `version` is older than the lowest one `range` takes. @param {{ range: string, version: string }} given */
function isTooOld({ range, version }) {
  if (!VERSION.test(range)) {
    return false;
  }

  const wanted = parts(range);
  const running = parts(version);
  const first = wanted.findIndex((part, index) => part !== running[index]);
  return first !== -1 && Number(running[first]) < Number(wanted[first]);
}

/** @param {unknown} list @returns {string[]} */
function ids(list) {
  return Array.isArray(list) ? list.filter(id => typeof id === "string") : [];
}

/**
 * @param {object} given
 * @param {typeof import("vscode")} given.vscode
 * @param {(message: string) => void} given.log
 */
function createRequirements({ vscode, log }) {
  /** The pack as first seen: a member the user removed is not installed again. @type {Set<string> | undefined} */
  let packed;
  /** Asked once each, whatever came of it. */
  const tried = new Set();
  let warned = "";

  /** @param {string} id @returns {Promise<boolean>} whether it was added */
  async function install(id) {
    tried.add(id);
    try {
      await vscode.commands.executeCommand(INSTALL_COMMAND, id);
      log(`Installed ${id}, which the manifest now names`);
      return true;
    } catch (error) {
      log(`Could not install ${id}, which the manifest names: ${Object(error).message}`);
      return false;
    }
  }

  /** @param {string} id */
  function isMissing(id) {
    return !tried.has(id) && vscode.extensions.getExtension(id) === undefined;
  }

  /**
   * @param {Record<string, unknown>} manifest The source's entries
   * @returns {Promise<boolean>} whether a dependency was added, which the running code may now use
   */
  return async function meet(manifest) {
    const range = String(Object(manifest["engines"]).vscode ?? "");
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
        log(`Could not activate ${id}: ${Object(error).message}`);
      }
    }
    for (const id of newlyPacked.filter(isMissing)) {
      await install(id);
    }
    return isDependencyAdded;
  };
}

module.exports = { createRequirements };
