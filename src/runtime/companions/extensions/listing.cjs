// @ts-check
// What the running extension's own entry of the installed extensions list does live. Setting its version aside for a
// moment makes VS Code read the installed manifest again for the Extensions view, which the extension host refuses to
// do for a running extension; and after a rename, the successor takes its place
"use strict";
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { changeList, readList } = require("./extensions-list.cjs");
const { REFRESH_SUFFIX } = require("../files.cjs");

/** How long VS Code is given to see one write of its list before the next. */
const SETTLE_MILLISECONDS = 1000;
/** How long VS Code may take to add the successor, and how often it is asked. */
const ADD_TIMEOUT_MILLISECONDS = 15_000;
const POLL_MILLISECONDS = 50;
/** The Extensions view's own Refresh, which runs its search again while it is on screen and takes no focus. */
const REFRESH_VIEW_COMMAND = "workbench.extensions.action.refreshExtension";

/** @param {{ one: string, other: string }} ids VS Code tells extensions apart without case */
function isSameId({ one, other }) {
  return one.toLowerCase() === other.toLowerCase();
}

/**
 * Has the rows the Extensions view shows follow the list, which they otherwise do only at its next search.
 * @param {object} given
 * @param {typeof import("vscode")} given.vscode
 * @param {() => Promise<unknown>} [given.settle] Resolves once VS Code has seen the last write
 */
async function refreshView({ vscode, settle = () => delay(SETTLE_MILLISECONDS) }) {
  await settle();
  await vscode.commands?.executeCommand(REFRESH_VIEW_COMMAND);
}

/**
 * Writes `version` into the installed manifest and the extension's entry of the list.
 * @param {{ list: string, manifest: string, id: string, version: string }} given
 */
async function writeVersion({ list, manifest, id, version }) {
  const content = JSON.parse(await readFile(manifest, "utf8"));
  const next = {
    ...content,
    version
  };
  await writeFile(manifest, `${JSON.stringify(next, undefined, 2)}\n`);
  await changeList({
    file: list,
    change: entries =>
      entries.map(entry =>
        isSameId({
          one: entry.identifier.id,
          other: id
        })
          ? {
              ...entry,
              version
            }
          : entry
      )
  });
}

/**
 * Has the Extensions view take the installed manifest as it is now. It ends on the version it began with, so VS Code
 * asks for no restart.
 * @param {object} given
 * @param {string} given.list The list's file
 * @param {string} given.extensionPath The installed extension
 * @param {string} given.id The extension's id
 * @param {() => Promise<unknown>} [given.settle] Resolves once VS Code has seen the first write
 */
async function refreshListing({ list, extensionPath, id, settle = () => delay(SETTLE_MILLISECONDS) }) {
  const manifest = path.join(extensionPath, "package.json");
  const current = String(JSON.parse(await readFile(manifest, "utf8")).version);
  const version = current.replace(REFRESH_SUFFIX, "");
  const target = {
    list,
    manifest,
    id
  };
  try {
    await writeVersion({
      ...target,
      version: `${version}${REFRESH_SUFFIX}`
    });
    await settle();
  } finally {
    await writeVersion({
      ...target,
      version
    });
  }
}

/**
 * Adds the successor of a renamed extension, which VS Code starts at once, then takes the old one off the list. The
 * caller has ended the old one's code, so the two never register at once.
 * @param {object} given
 * @param {typeof import("vscode")} given.vscode
 * @param {string} given.list The list's file
 * @param {string} given.ownId The renamed extension's id
 * @param {{ id: string, version: string, location: string }} given.successor
 * @param {number} [given.timeout]
 * @param {() => Promise<unknown>} [given.settle] As for the view's refresh
 * @throws {Error} When VS Code does not add it, which leaves both listed for a window reload.
 */
async function handOver(given) {
  const { vscode, list, ownId, successor, timeout, settle } = given;
  const { id, version, location } = successor;
  const entries = await readList(list);
  const isListed = entries.some(entry =>
    isSameId({
      one: entry.identifier.id,
      other: ownId
    })
  );
  const isHeld = entries.some(entry =>
    isSameId({
      one: entry.identifier.id,
      other: id
    })
  );
  if (!isListed && isHeld) {
    return false;
  }

  const added = {
    identifier: {
      id
    },
    version,
    location: vscode.Uri.file(location).toJSON()
  };
  await changeList({
    file: list,
    change: held => [
      ...held.filter(
        entry =>
          !isSameId({
            one: entry.identifier.id,
            other: id
          })
      ),
      added
    ]
  });

  const deadline = Date.now() + (timeout ?? ADD_TIMEOUT_MILLISECONDS);
  while (vscode.extensions.getExtension(id) === undefined) {
    if (Date.now() > deadline) {
      throw new Error(`VS Code did not add ${id}`);
    }

    await delay(POLL_MILLISECONDS);
  }

  await changeList({
    file: list,
    change: held =>
      held.filter(
        entry =>
          !isSameId({
            one: entry.identifier.id,
            other: ownId
          })
      )
  });
  await refreshView({
    vscode,
    ...(settle && {
      settle
    })
  });
  return true;
}

module.exports = {
  handOver,
  refreshListing,
  refreshView
};
