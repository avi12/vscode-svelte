// What the running extension's own entry of the installed extensions list does live. Setting its version aside for a
// moment makes VS Code read the installed manifest again for the Extensions view, which the extension host refuses to
// do for a running extension; and after a rename, the successor takes its place

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type * as vscodeTypes from "vscode";

import { REFRESH_SUFFIX } from "#runtime/companions/files.ts";

import { changeList, readList } from "./extensions-list.ts";

/** How long VS Code is given to see one write of its list before the next. */
const SETTLE_MILLISECONDS = 1000;
/** How long VS Code may take to add the successor, and how often it is asked. */
const ADD_TIMEOUT_MILLISECONDS = 15_000;
const POLL_MILLISECONDS = 50;
/** The Extensions view's own Refresh, which runs its search again while it is on screen and takes no focus. */
const REFRESH_VIEW_COMMAND = "workbench.extensions.action.refreshExtension";

/** Whether two extension ids are the same, since VS Code ignores their case. */
function isSameId({ one, other }: { one: string; other: string }) {
  return one.toLowerCase() === other.toLowerCase();
}

/** Has the rows the Extensions view shows follow the list, which they otherwise do only at its next search. */
export async function refreshView({
  vscode,
  settle = () => delay(SETTLE_MILLISECONDS)
}: {
  vscode: typeof vscodeTypes;
  /** Resolves once VS Code has seen the last write */
  settle?: () => Promise<unknown>;
}) {
  await settle();
  await vscode.commands?.executeCommand(REFRESH_VIEW_COMMAND);
}

/** Writes `version` into the installed manifest and the extension's entry of the list. */
async function writeVersion({
  list,
  manifest,
  id,
  version
}: {
  list: string;
  manifest: string;
  id: string;
  version: string;
}) {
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
 */
export async function refreshListing({
  list,
  extensionPath,
  id,
  settle = () => delay(SETTLE_MILLISECONDS)
}: {
  /** The list's file */
  list: string;
  /** The installed extension */
  extensionPath: string;
  /** The extension's id */
  id: string;
  /** Resolves once VS Code has seen the first write */
  settle?: () => Promise<unknown>;
}) {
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
 * @throws When VS Code does not add it, which leaves both listed for a window reload.
 */
export async function handOver(given: {
  vscode: typeof vscodeTypes;
  /** The list's file */
  list: string;
  /** The renamed extension's id */
  ownId: string;
  successor: {
    id: string;
    version: string;
    location: string;
  };
  timeout?: number;
  /** As for the view's refresh */
  settle?: () => Promise<unknown>;
}) {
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
