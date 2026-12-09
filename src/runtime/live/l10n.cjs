// @ts-check
// `vscode.l10n` for host modules in a display language other than English. VS Code reads an extension's bundle once,
// before it activates, so this answers in its place from the source bundle, which it rereads when it changes. Lookup,
// keys and placeholders are VS Code's own (`ExtHostLocalizationService`): the one file
// `<l10n>/bundle.l10n.<env.language>.json`, with no parent locale, and the message itself where that has none.
"use strict";
const { readFileSync, unwatchFile, watchFile } = require("node:fs");
const path = require("node:path");
const { POLL_MILLISECONDS } = require("../host/signal/signals.cjs");
const { createStore } = require("../swap/kernel.cjs");

/** The display language VS Code loads no bundle for. */
const DEFAULT_LANGUAGE = "en";
const MANIFEST_FILE = "package.json";
/** `{0}` and `{name}` alike. */
const PLACEHOLDER = /{([^}]+)}/g;
const BYTE_ORDER_MARK = /^﻿/;

/** @typedef {Record<string, string>} Contents */
/** @typedef {{ file: string, text: string, contents: Contents }} Bundle */
/**
 * @typedef {object} L10nModule
 * @property {{ language: string }} [env]  Names the display language
 * @property {{ file(path: string): unknown }} Uri  VS Code's URI class
 */

/**
 * `message` with each placeholder that `values` holds replaced.
 * @param {{ message: string, values: any }} parts
 * @returns {string}
 */
function format({ message, values }) {
  return Object.keys(values).length === 0
    ? message
    : message.replace(PLACEHOLDER, (match, name) => values[name] ?? match);
}

/** What `file` holds, or `undefined` when there is none. @param {string} file */
function readIfPresent(file) {
  try {
    return readFileSync(file, "utf8").replace(BYTE_ORDER_MARK, "");
  } catch (error) {
    if (Object(error).code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

/**
 * The `l10n` namespace of the extension in `root`, or `undefined` in English, where VS Code's own does the same.
 * @param {object} parts
 * @param {L10nModule} parts.vscode  The real module
 * @param {string} parts.root  The extension's source folder
 * @param {(message: string) => void} parts.log
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createL10n({ vscode, root, log, store = createStore() }) {
  const language = vscode.env?.language;
  if (language === undefined || language === DEFAULT_LANGUAGE) {
    return undefined;
  }

  const manifest = path.join(root, MANIFEST_FILE);
  const state = store.state({
    name: "l10n",
    create: () => ({
      /** Where the manifest says the bundle is, read or not. */
      location: /** @type {string | undefined} */ (undefined),
      bundle: /** @type {Bundle | undefined} */ (undefined)
    })
  });

  function locate() {
    const text = readIfPresent(manifest);
    const folder = text === undefined ? undefined : JSON.parse(text).l10n;
    return folder ? path.join(root, folder, `bundle.l10n.${language}.json`) : undefined;
  }

  /** @returns {Bundle | undefined} */
  function load() {
    const { location } = state;
    const text = location === undefined ? undefined : readIfPresent(location);
    if (location === undefined || text === undefined) {
      return undefined;
    }

    const contents = JSON.parse(text);
    return contents
      ? {
          file: location,
          text,
          contents
        }
      : undefined;
  }

  /** Reads anew; a file that cannot be read, such as a half written one, leaves what was loaded. */
  function reread() {
    try {
      state.location = locate();
      state.bundle = load();
    } catch (error) {
      log(`Could not load the translations of ${language}\n${Object(error).message}`);
    }
  }

  /**
   * @param {{ message: string, args?: unknown, comment?: string | string[] }} details
   * @returns {string}
   */
  function translate({ message, args, comment }) {
    const hasComment = comment !== undefined && comment.length > 0;
    const key = hasComment ? `${message}/${Array.isArray(comment) ? comment.join("") : comment}` : message;
    return format({
      message: state.bundle?.contents[key] ?? message,
      values: args ?? {}
    });
  }

  /**
   * VS Code's overloads: a message with its values, or one record of them, or the options object.
   * @param {...any} params
   */
  function localize(...params) {
    const [first, ...rest] = params;
    if (typeof first !== "string") {
      return translate(first);
    }

    return translate({
      message: first,
      args: typeof rest[0] === "object" ? rest[0] : rest
    });
  }

  const namespace = store.facading({
    name: "l10n",
    get: {
      bundle: () => state.bundle?.contents,
      uri: () => state.bundle && vscode.Uri.file(state.bundle.file)
    },
    call: {
      t: (/** @type {undefined} */ _record, /** @type {any[]} */ ...params) => localize(...params)
    }
  });

  reread();
  return {
    api: namespace(undefined),
    /**
     * Rereads on every change of the bundle, or of the manifest, which names its folder.
     * @param {() => void} onChange  Called when what `t` answers from changed
     * @returns {() => void} Stops watching
     */
    watch(onChange) {
      /** @type {string | undefined} */
      let watched;
      function listener() {
        const previous = state.bundle;
        reread();
        follow();

        if (previous?.text !== state.bundle?.text) {
          onChange();
        }
      }
      /** Moves the watch to where the bundle is now. */
      function follow() {
        if (watched === state.location) {
          return;
        }

        if (watched !== undefined) {
          unwatchFile(watched, listener);
        }

        watched = state.location;

        if (watched !== undefined) {
          watchFile(watched, { interval: POLL_MILLISECONDS }, listener);
        }
      }
      watchFile(manifest, { interval: POLL_MILLISECONDS }, listener);
      follow();
      // What changed since the first read
      listener();
      return () => {
        unwatchFile(manifest, listener);

        if (watched !== undefined) {
          unwatchFile(watched, listener);
        }
      };
    }
  };
}

module.exports = { createL10n };
