// `vscode.l10n` for host modules in a display language other than English. VS Code reads an extension's bundle once,
// before it activates, so this answers in its place from the source bundle, which it rereads when it changes. Lookup,
// keys and placeholders are VS Code's own (`ExtHostLocalizationService`): the one file
// `<l10n>/bundle.l10n.<env.language>.json`, with no parent locale, and the message itself where that has none.

import { readFileSync, unwatchFile, watchFile } from "node:fs";
import path from "node:path";

import { POLL_MILLISECONDS } from "#runtime/host/signal/signals.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isObject } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    l10n: {
      location: string | undefined;
      bundle: Bundle | undefined;
    };
  }
}

/** The display language VS Code loads no bundle for. */
const DEFAULT_LANGUAGE = "en";
const MANIFEST_FILE = "package.json";
/** `{0}` and `{name}` alike. */
const PLACEHOLDER = /{([^}]+)}/g;
const BYTE_ORDER_MARK = /^﻿/;

const isManifest = lazyGuard(z => z.object({ l10n: z.optional(z.string()) }));

const isContents = lazyGuard(z => z.record(z.string(), z.string()));

/** VS Code's options object of `t`. */
const isMessageOptions = lazyGuard(z =>
  z.object({
    message: z.string(),
    args: z.optional(z.custom<object>(value => typeof value === "object" && value !== null)),
    comment: z.optional(z.union([z.string(), z.array(z.string())]))
  })
);

interface Bundle {
  file: string;
  text: string;
  contents: Record<string, string>;
}
interface L10nModule extends Record<"Uri", { file(path: string): unknown }> {
  /** Names the display language */
  env?: { language: string };
  /** VS Code's URI class */
}

/** `message` with each placeholder that `values` holds replaced. */
function format({ message, values }: { message: string; values: object }) {
  return Object.keys(values).length === 0
    ? message
    : message.replace(PLACEHOLDER, (match, name: string) => {
        const value = isObject(values) ? values[name] : undefined;
        return String(value ?? match);
      });
}

/** What `file` holds, or `undefined` when there is none. */
function readIfPresent(file: string) {
  try {
    return readFileSync(file, "utf8").replace(BYTE_ORDER_MARK, "");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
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
  store?: Store;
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
      location: undefined,
      bundle: undefined
    })
  });

  function locate() {
    const text = readIfPresent(manifest);
    const parsed: unknown = text === undefined ? undefined : JSON.parse(text);
    const folder = isManifest(parsed) ? parsed.l10n : undefined;
    return folder ? path.join(root, folder, `bundle.l10n.${language}.json`) : undefined;
  }

  function load() {
    const { location } = state;
    const text = location === undefined ? undefined : readIfPresent(location);
    if (location === undefined || text === undefined) {
      return undefined;
    }

    const contents: unknown = JSON.parse(text);
    return isContents(contents)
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
      log(`Could not load the translations of ${language}\n${error instanceof Error ? error.message : error}`);
    }
  }

  function translate({
    message,
    args,
    comment
  }: {
    message: string;
    args?: object | undefined;
    comment?: string | string[] | undefined;
  }) {
    const hasComment = comment !== undefined && comment.length > 0;
    const key = hasComment ? `${message}/${Array.isArray(comment) ? comment.join("") : comment}` : message;
    return format({
      message: state.bundle?.contents[key] ?? message,
      values: args ?? {}
    });
  }

  /** VS Code's overloads: a message with its values, or one record of them, or the options object. */
  function localize(...params: unknown[]) {
    const [first, ...rest] = params;
    if (typeof first !== "string") {
      if (!isMessageOptions(first)) {
        throw new TypeError("t takes a message or its options");
      }

      return translate(first);
    }

    return translate({
      message: first,
      args: typeof rest[0] === "object" && rest[0] !== null ? rest[0] : rest
    });
  }

  const namespace = store.facading({
    name: "l10n",
    get: {
      bundle: () => state.bundle?.contents,
      uri: () => state.bundle && vscode.Uri.file(state.bundle.file)
    },
    call: {
      t: (_record: undefined, ...params: unknown[]) => localize(...params)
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
    watch(onChange: () => void) {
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
