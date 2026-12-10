// Follows the plan of the installed extension's companions: applies it when the loader starts and each time
// `vscode-dev` writes another.

import { readFileSync } from "node:fs";
import { utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import type * as vscodeTypes from "vscode";
import type { ExtensionContext } from "vscode";

import { messageOf } from "#runtime/shared/zod/errors.ts";

import { createPlanApplier } from "./apply.ts";
import { leave, receive } from "./carryover.ts";
import { changeList, listFile, readList } from "./extensions/extensions-list.ts";
import { handOver, refreshListing, refreshView } from "./extensions/listing.ts";
import type { CompanionIo } from "./extensions/reconcile.ts";
import { ACTIVE_FILE, ASSETS_FILE, BUNDLES_FILE, PLAN_PATH, SEEDED_FILE } from "./files.ts";
import { blockedReason } from "./manifest/support.ts";
import { pollContents } from "./poll-file.ts";

/** How often the running loader says so. */
const BEAT_MILLISECONDS = 2000;

/** Where `vscode-dev` writes the packages of TypeScript server plugins. */
const PLUGIN_ENTRIES = "node_modules/";
/** The command of VS Code's TypeScript extension, which restarts only its server. */
const RESTART_TYPESCRIPT = "typescript.restartTsServer";

/** What `file` holds, nothing while it does not exist. */
function readText(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** The files of the installed extension's profile. */
function nodeIo({ vscode, context }: { vscode: typeof vscodeTypes; context: ExtensionContext }) {
  function file() {
    return listFile({
      extensionPath: context.extensionPath,
      globalStoragePath: context.globalStorageUri.fsPath
    });
  }
  const companionIo: CompanionIo = {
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
  return companionIo;
}

/** Applies the companion extensions and follows the changes to them. */
export function followCompanions(parts: {
  vscode: typeof vscodeTypes;
  context: ExtensionContext;
  visibleViews: () => string[];
  log: (message: string) => void;
  /** Contributions were added, with these views */
  onAdded: (addedViews: string[]) => void;
  timeout?: number;
  /** An extension the manifest now depends on was added */
  onDependencies?: () => void;
  /** Gives up what a renamed extension's successor registers */
  release?: (successor: string) => Promise<unknown>;
}) {
  const { vscode, context, visibleViews, log, onAdded, timeout, onDependencies, release } = parts;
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
    ...(timeout !== undefined && {
      timeout
    })
  });

  /** Calls `onFiles` with the files each new announcement `name` beside the plan holds. */
  function watchAnnounced({ name, onFiles }: { name: string; onFiles: (files: string[]) => void }) {
    const announced = path.join(path.dirname(file), name);
    return pollContents({
      file: announced,
      onChange() {
        const text = readText(announced);
        // A half written one is read whole by the look its end changes
        if (text.endsWith("}")) {
          onFiles(JSON.parse(text).files);
        }
      }
    });
  }

  /** A TypeScript server plugin's entry, which the server keeps as it first loaded it. */
  function isPluginEntry(bundle: string) {
    return bundle.startsWith(PLUGIN_ENTRIES);
  }

  function takeBundles({ bundles, onBundles }: { bundles: string[]; onBundles: (files: string[]) => void }) {
    if (bundles.some(isPluginEntry)) {
      Promise.resolve(vscode.commands.executeCommand(RESTART_TYPESCRIPT)).catch(error =>
        log(`Run "TypeScript: Restart TS Server" yourself: ${messageOf(error)}`)
      );
    }

    const hosted = bundles.filter(bundle => !isPluginEntry(bundle));
    if (hosted.length > 0) {
      onBundles(hosted);
    }
  }

  /** What a predecessor left is taken once, before the code runs. */
  let received: Promise<void> | undefined;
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
    /** Calls back when the workspace folders change. */
    watchWorkspace(onChange: () => void) {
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
    /** Calls back with the bundle files that changed. */
    watchBundles: (onBundles: (files: string[]) => void) =>
      watchAnnounced({
        name: BUNDLES_FILE,
        onFiles: bundles =>
          takeBundles({
            bundles,
            onBundles
          })
      }),
    /** Calls back with the asset files that changed. */
    watchAssets: (onAssets: (files: string[]) => void) =>
      watchAnnounced({
        name: ASSETS_FILE,
        onFiles: onAssets
      }),
    /** Calls back when the watched file changes. */
    watch(onChange: () => void) {
      const stopPolling = pollContents({
        file,
        onChange
      });
      // Tells `vscode-dev` that the extension runs, so that it is not taken off the list for new activation events
      function beat() {
        writeFile(path.join(file, "..", ACTIVE_FILE), "").catch(() => {});
      }
      beat();
      const beating = setInterval(beat, BEAT_MILLISECONDS);
      return () => {
        clearInterval(beating);
        stopPolling();
      };
    }
  };
}
