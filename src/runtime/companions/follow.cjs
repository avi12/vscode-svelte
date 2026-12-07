// @ts-check
// Follows the plan of the installed extension's companions: applies it when the loader starts and each time
// `vscode-dev` writes another.
"use strict";
const { readFileSync, unwatchFile, watchFile } = require("node:fs");
const { utimes } = require("node:fs/promises");
const path = require("node:path");
const { POLL_MILLISECONDS } = require("../host/signals.cjs");
const { createPlanApplier } = require("./apply.cjs");
const { changeList, listFile, readList } = require("./extensions-list.cjs");
const { ASSETS_FILE, BUNDLES_FILE, PLAN_PATH } = require("./files.cjs");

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
 * @param {{ extensionPath: string, globalStorageUri: { fsPath: string } }} context
 * @returns {import("./reconcile.cjs").CompanionIo}
 */
function nodeIo(context) {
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
    locate: location => location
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
 */
function followCompanions({ vscode, context, visibleViews, log, onAdded, timeout }) {
  // A context of no installed extension, as a test's, has no plan
  const file = path.join(context.extensionPath ?? "", ...PLAN_PATH);
  const reconcile = createPlanApplier({
    vscode,
    context,
    visibleViews,
    log,
    onAdded,
    readPlan: () => readText(file),
    io: nodeIo(context),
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

  return {
    reconcile,
    /** @param {(files: string[]) => void} onBundles  Called with the new bundles the host modules run */
    watchBundles: onBundles =>
      watchAnnounced({
        name: BUNDLES_FILE,
        onFiles: onBundles
      }),
    /** @param {(files: string[]) => void} onAssets  Called with the files the host modules may read that differ */
    watchAssets: onAssets =>
      watchAnnounced({
        name: ASSETS_FILE,
        onFiles: onAssets
      }),
    /** @param {() => void} onChange  Called for each new plan */
    watch(onChange) {
      function listener() {
        return onChange();
      }
      watchFile(file, { interval: POLL_MILLISECONDS }, listener);
      return () => unwatchFile(file, listener);
    }
  };
}

module.exports = { followCompanions };
