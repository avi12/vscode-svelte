// @ts-check
// Follows the plan of the installed extension's companions: applies it when the loader starts and each time
// `vscode-dev` writes another.
"use strict";
const { readFileSync, unwatchFile, watchFile } = require("node:fs");
const { utimes, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { POLL_MILLISECONDS } = require("../host/signals.cjs");
const { createPlanApplier } = require("./apply.cjs");
const { leave, receive } = require("./carryover.cjs");
const { changeList, listFile, readList } = require("./extensions-list.cjs");
const { ACTIVE_FILE, ASSETS_FILE, BUNDLES_FILE, PLAN_PATH, SEEDED_FILE } = require("./files.cjs");
const { handOver, refreshListing, refreshView } = require("./listing.cjs");
const { blockedReason } = require("./manifest/support.cjs");

/** How often the running loader says so. */
const BEAT_MILLISECONDS = 2000;

/** Where `vscode-dev` writes the packages of TypeScript server plugins. */
const PLUGIN_ENTRIES = "node_modules/";
/** The command of VS Code's TypeScript extension, which restarts only its server. */
const RESTART_TYPESCRIPT = "typescript.restartTsServer";

/** What `file` holds, nothing while it does not exist. @param {string} file */
function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/**
 * The files of the installed extension's profile.
 * @param {{ vscode: typeof import("vscode"), context: import("vscode").ExtensionContext }} parts
 * @returns {import("./reconcile.cjs").CompanionIo}
 */
function nodeIo({ vscode, context }) {
  function file() {
    return listFile({
      extensionPath: context.extensionPath,
      globalStoragePath: context.globalStorageUri.fsPath
    });
  }
  return {
    readList: () => readList(file()),
    changeList: change =>
      changeList({
        file: file(),
        change
      }),
    touch(files) {
      const now = new Date();
      return Promise.all(files.map(target => utimes(target, now, now)));
    },
    locate: location => location,
    // With no companion too: nothing is left for the loader to add, so activation may be left to its events
    markSeeded: () => writeFile(path.join(context.extensionPath, ...PLAN_PATH, "..", SEEDED_FILE), ""),
    async refreshListing() {
      await refreshListing({
        list: file(),
        extensionPath: context.extensionPath,
        id: context.extension.id
      });
      await refreshView({ vscode });
    },
    async handOver(successor) {
      await leave({
        context,
        successor: successor.id
      });
      return handOver({
        vscode,
        list: file(),
        ownId: context.extension.id,
        successor
      });
    }
  };
}

/**
 * @param {object} parts
 * @param {typeof import("vscode")} parts.vscode
 * @param {import("vscode").ExtensionContext} parts.context
 * @param {() => string[]} parts.visibleViews
 * @param {(message: string) => void} parts.log
 * @param {(addedViews: string[]) => void} parts.onAdded  Contributions were added, with these views
 * @param {number} [parts.timeout]
 * @param {() => void} [parts.onDependencies]  An extension the manifest now depends on was added
 * @param {(successor: string) => Promise<unknown>} [parts.release]  Gives up what a renamed extension's successor registers
 * @param {() => string[]} [parts.openViews]  The ids of the webview views that hold a page, which a rename waits for
 */
function followCompanions(parts) {
  const { vscode, context, visibleViews, log, onAdded, timeout, onDependencies, release, openViews } = parts;
  // A context of no installed extension, as a test's, has no plan
  const file = path.join(context.extensionPath ?? "", ...PLAN_PATH);
  const reconcile = createPlanApplier({
    vscode,
    context,
    visibleViews,
    log,
    onAdded,
    readPlan: () => readText(file),
    io: nodeIo({
      vscode,
      context
    }),
    ...(onDependencies && {
      onDependencies
    }),
    ...(release && {
      release
    }),
    ...(openViews && {
      openViews
    }),
    ...(timeout !== undefined && {
      timeout
    })
  });

  /**
   * Calls `onFiles` with the files each new announcement `name` beside the plan holds.
   * @param {{ name: string, onFiles: (files: string[]) => void }} parts
   */
  function watchAnnounced({ name, onFiles }) {
    const announced = path.join(path.dirname(file), name);
    let last = readText(announced);
    function listener() {
      const text = readText(announced);
      // A half written one is read whole by a later look
      const isNew = text !== last && text.endsWith("}");
      if (isNew) {
        last = text;
        onFiles(JSON.parse(text).files);
      }
    }
    watchFile(announced, { interval: POLL_MILLISECONDS }, listener);
    return () => unwatchFile(announced, listener);
  }

  /** A TypeScript server plugin's entry, which the server keeps as it first loaded it. */
  function isPluginEntry(/** @type {string} */ bundle) {
    return bundle.startsWith(PLUGIN_ENTRIES);
  }

  /** @param {{ bundles: string[], onBundles: (files: string[]) => void }} parts */
  function takeBundles({ bundles, onBundles }) {
    if (bundles.some(isPluginEntry)) {
      Promise.resolve(vscode.commands.executeCommand(RESTART_TYPESCRIPT)).catch(error =>
        log(`Run "TypeScript: Restart TS Server" yourself: ${Object(error).message}`)
      );
    }

    const hosted = bundles.filter(bundle => !isPluginEntry(bundle));
    if (hosted.length > 0) {
      onBundles(hosted);
    }
  }

  /** What a predecessor left is taken once, before the code runs. @type {Promise<void> | undefined} */
  let received;
  /** Said once per reason, not at every look. */
  let blocked = "";
  return {
    async reconcile() {
      await (received ??= receive({
        context,
        log
      }));
      await reconcile();
    },
    handOver: reconcile.handOver,
    /** Whether the entrypoints do not run in this window, which the log says once. */
    isBlocked() {
      const reason =
        blockedReason({
          vscode,
          plan: reconcile.current()
        }) ?? "";
      const isNews = reason !== "" && reason !== blocked;
      blocked = reason;

      if (isNews) {
        log(`The extension's code does not run here: ${reason}`);
      }

      return reason !== "";
    },
    /** @param {() => void} onChange  Called when the workspace's trust or folders change */
    watchWorkspace(onChange) {
      const subscriptions = [
        vscode.workspace?.onDidGrantWorkspaceTrust?.(onChange),
        vscode.workspace?.onDidChangeWorkspaceFolders?.(onChange)
      ];
      return () => {
        for (const subscription of subscriptions) {
          subscription?.dispose();
        }
      };
    },
    /** @param {(files: string[]) => void} onBundles  Called with the new bundles the host modules run */
    watchBundles: onBundles =>
      watchAnnounced({
        name: BUNDLES_FILE,
        onFiles: bundles =>
          takeBundles({
            bundles,
            onBundles
          })
      }),
    /** @param {(files: string[]) => void} onAssets  Called with the files the host modules may read that differ */
    watchAssets: onAssets =>
      watchAnnounced({
        name: ASSETS_FILE,
        onFiles: onAssets
      }),
    /** @param {() => void} onChange  Called for each new plan, and while a rename waits for views to close */
    watch(onChange) {
      function listener() {
        return onChange();
      }
      watchFile(file, { interval: POLL_MILLISECONDS }, listener);
      // Tells `vscode-dev` that the extension runs, so that it is not taken off the list for new activation events
      function beat() {
        writeFile(path.join(file, "..", ACTIVE_FILE), "").catch(() => {});
      }
      beat();
      const beating = setInterval(beat, BEAT_MILLISECONDS);
      const waiting = setInterval(() => {
        if (reconcile.isPending()) {
          onChange();
        }
      }, POLL_MILLISECONDS);
      return () => {
        clearInterval(waiting);
        clearInterval(beating);
        unwatchFile(file, listener);
      };
    }
  };
}

module.exports = { followCompanions };
