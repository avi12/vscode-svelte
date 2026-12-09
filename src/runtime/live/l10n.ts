// `vscode.l10n` for host modules in a display language other than English. VS Code reads an extension's bundle once,
// before it activates, so this answers in its place from the source bundle, which it rereads when it changes. Lookup,
// keys and placeholders are VS Code's own (`ExtHostLocalizationService`): the one file
// `<l10n>/bundle.l10n.<env.language>.json`, with no parent locale, and the message itself where that has none.

import { readFileSync, unwatchFile, watchFile } from "node:fs";
import path from "node:path";

import { POLL_MILLISECONDS } from "../host/signal/signals.ts";
import { createStore } from "../swap/kernel.ts";

/** The display language VS Code loads no bundle for. */
const DEFAULT_LANGUAGE = "en";
const MANIFEST_FILE = "package.json";
/** `{0}` and `{name}` alike. */
const PLACEHOLDER = /{([^}]+)}/g;
const BYTE_ORDER_MARK = /^﻿/;

type Contents = Record<string, string>;
interface Bundle {
  file: string;
  text: string;
  contents: Contents;
}
interface L10nModule {
  /** Names the display language */
  env?: { language: string };
  /** VS Code's URI class */
  Uri: { file(path: string): unknown };
}

/** `message` with each placeholder that `values` holds replaced. */
function format({ message, values }: { message: string; values: any }): string {
  return Object.keys(values).length === 0
    ? message
    : message.replace(PLACEHOLDER, (match, name) => values[name] ?? match);
}

/** What `file` holds, or `undefined` when there is none. */
function readIfPresent(file: string) {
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
 */
export function createL10n({
  vscode,
  root,
  log,
  store = createStore()
}: {
  /** The real module */
  vscode: L10nModule;
  /** The extension's source folder */
  root: string;
  log: (message: string) => void;
  store?: import("../swap/kernel.ts").Store;
}) {
  const language = vscode.env?.language;
  if (language === undefined || language === DEFAULT_LANGUAGE) {
    return undefined;
  }

  const manifest = path.join(root, MANIFEST_FILE);
  const state = store.state({
    name: "l10n",
    create: () => ({
      /** Where the manifest says the bundle is, read or not. */
      location: undefined as string | undefined,
      bundle: undefined as Bundle | undefined
    })
  });

  function locate() {
    const text = readIfPresent(manifest);
    const folder = text === undefined ? undefined : JSON.parse(text).l10n;
    return folder ? path.join(root, folder, `bundle.l10n.${language}.json`) : undefined;
  }

  function load(): Bundle | undefined {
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

  function translate({
    message,
    args,
    comment
  }: {
    message: string;
    args?: unknown;
    comment?: string | string[];
  }): string {
    const hasComment = comment !== undefined && comment.length > 0;
    const key = hasComment ? `${message}/${Array.isArray(comment) ? comment.join("") : comment}` : message;
    return format({
      message: state.bundle?.contents[key] ?? message,
      values: args ?? {}
    });
  }

  /** VS Code's overloads: a message with its values, or one record of them, or the options object. */
  function localize(...params: any[]) {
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
      t: (_record: undefined, ...params: any[]) => localize(...params)
    }
  });

  reread();
  return {
    api: namespace(undefined),
    /**
     * Rereads on every change of the bundle, or of the manifest, which names its folder.
     * @param onChange - Called when what `t` answers from changed
     * @returns Stops watching
     */
    watch(onChange: () => void): () => void {
      let watched: string | undefined;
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
