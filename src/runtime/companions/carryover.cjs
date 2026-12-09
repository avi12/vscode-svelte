// @ts-check
// A renamed extension is another one to VS Code, with state, secrets and storage folders of its own. The old one hands
// its state and folders to its successor in memory, as both run in this extension host. Secrets stay behind: every
// extension of the host can read that memory, and there is no channel only the two share
"use strict";
const { cp } = require("node:fs/promises");

/** What waits for each successor, by its id; a symbol every copy of the loader shares. */
const CARRIED = Symbol.for("vscode-svelte.carried-state");
const MEMENTOS = /** @type {const} */ (["globalState", "workspaceState"]);
const FOLDERS = /** @type {const} */ (["globalStorageUri", "storageUri"]);

/** @typedef {import("vscode").ExtensionContext} Context */
/**
 * @typedef {object} Carried
 * @property {[typeof MEMENTOS[number], string, unknown][]} state  Each memento's entries
 * @property {boolean} hasSecrets  Whether the old one holds secrets, which the new one is told
 * @property {Partial<Record<typeof FOLDERS[number], string>>} folders  The storage folders
 */

/** @returns {Map<string, Carried>} */
function waiting() {
  const shared = /** @type {typeof globalThis & { [CARRIED]?: Map<string, Carried> }} */ (globalThis);
  return (shared[CARRIED] ??= new Map());
}

/**
 * Keeps what this extension holds for the extension `successor`.
 * @param {{ context: Context, successor: string }} parts
 */
async function leave({ context, successor }) {
  const secrets = (await context.secrets?.keys?.()) ?? [];
  /** @type {Carried} */
  const carried = {
    state: MEMENTOS.flatMap(name =>
      (context[name]?.keys() ?? []).map(
        key => /** @type {Carried["state"][number]} */ ([name, key, context[name].get(key)])
      )
    ),
    hasSecrets: secrets.length > 0,
    folders: Object.fromEntries(FOLDERS.map(name => [name, context[name]?.fsPath]))
  };
  waiting().set(successor.toLowerCase(), carried);
}

/**
 * Takes what a predecessor left for this extension, before any of its code runs. What it already holds stays.
 * @param {{ context: Context, log: (line: string) => void }} parts
 */
async function receive({ context, log }) {
  const id = context.extension?.id?.toLowerCase();
  const carried = id === undefined ? undefined : waiting().get(id);
  if (!carried) {
    return;
  }

  waiting().delete(/** @type {string} */ (id));
  try {
    for (const [name, key, value] of carried.state) {
      if (context[name].get(key) === undefined) {
        await context[name].update(key, value);
      }
    }
    for (const name of FOLDERS) {
      const from = carried.folders[name];
      const to = context[name]?.fsPath;
      if (from && to) {
        await cp(from, to, {
          recursive: true,
          force: false
        }).catch(error => {
          // The old one never wrote any file
          if (Object(error).code !== "ENOENT") {
            throw error;
          }
        });
      }
    }
    const left = carried.hasSecrets ? "; its secrets stay with the old id, so enter them again" : "";
    log(`Took over the state and storage of the extension before the rename${left}`);
  } catch (error) {
    log(`Could not take over all of the renamed extension's data: ${Object(error).message}`);
  }
}

module.exports = {
  leave,
  receive
};
