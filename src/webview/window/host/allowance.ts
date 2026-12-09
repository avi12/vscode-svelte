// What a page may ask of the host. Nothing is allowed unless the extension names it
import type { ApiAllowance } from "#webview/api/host/allowance.ts";
import type { WindowCall } from "#webview/window/protocol.ts";
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";
import type { WindowEvent, WindowMethod } from "#webview/window/schema/names.ts";
import type { WindowSubscription } from "#webview/window/schema/workspace.ts";

/** The calls allowed by naming what they may reach, rather than the method. */
type ScopedMethod =
  | typeof WINDOW_METHOD.EXECUTE_COMMAND
  | typeof WINDOW_METHOD.GET_CONFIGURATION
  | typeof WINDOW_METHOD.UPDATE_CONFIGURATION
  | typeof WINDOW_METHOD.READ_FILE
  | typeof WINDOW_METHOD.READ_DIRECTORY
  | typeof WINDOW_METHOD.STAT
  | typeof WINDOW_METHOD.WRITE_FILE
  | typeof WINDOW_METHOD.CREATE_DIRECTORY
  | typeof WINDOW_METHOD.DELETE
  | typeof WINDOW_METHOD.RENAME
  | typeof WINDOW_METHOD.COPY
  | typeof WINDOW_METHOD.FETCH;

/** The events allowed by naming what they may reach. */
type ScopedEvent = typeof WINDOW_EVENT.CHANGE_CONFIGURATION | typeof WINDOW_EVENT.WATCH_FILES;

/** What a page may call through `vscode-svelte/window`; everything left out is refused. */
export interface WindowAllowance {
  /** The calls the page may make; those with a list of their own below are allowed through it instead. */
  methods?: readonly Exclude<WindowMethod, ScopedMethod>[];
  /**
   * The events the page may subscribe to; `workspace.onDidChangeConfiguration` follows `configuration` and
   * `workspace.createFileSystemWatcher` follows `files` instead.
   */
  events?: readonly Exclude<WindowEvent, ScopedEvent>[];
  /** The command ids `commands.executeCommand` may run. The page chooses their arguments: treat those as untrusted. */
  commands?: readonly string[];
  /**
   * The settings the page may read and watch; each entry also covers the settings below it, as `editor` covers
   * `editor.fontSize`. Settings can hold secrets: name no more than the page shows.
   */
  configuration?: readonly string[];
  /** The settings the page may write, covered as in `configuration`; reading them still needs `configuration`. */
  writableConfiguration?: readonly string[];
  /**
   * The files and folders the page may read, list, stat, watch and (with `window.showTextDocument` in `methods`) open, relative to
   * any workspace folder; each covers what lies below it, and `""` the whole folder. Symbolic links are never followed.
   */
  files?: readonly string[];
  /** The files the page may create and overwrite, covered as in `files`; reading them still needs `files`. */
  writableFiles?: readonly string[];
  /** The URI schemes `env.openExternal` may open; `https` and `mailto` when omitted. */
  externalSchemes?: readonly string[];
  /** The origins (`https://api.example.com`) the host may `fetch` for a page whose own `fetch` CORS stops; none when omitted. */
  fetchOrigins?: readonly string[];
  /**
   * The rest of the VS Code API, through the typed client of `vscode-svelte/api`: whole namespaces, or single members.
   * Terminals, tasks, debugging, authentication and secrets are never reachable, and what the lists above scope (commands,
   * settings, files, the clipboard) stays with them.
   */
  api?: ApiAllowance;
}

/** What a method named in `methods` is further bound to: nothing, or the readable files. */
const Bound = {
  NONE: "none",
  FILES: "files"
} as const;

/** Every method allowed by its name; a new method does not type-check until it is given its rule here. */
const NAMED_METHODS = {
  [WINDOW_METHOD.SHOW_QUICK_PICK]: Bound.NONE,
  [WINDOW_METHOD.SHOW_INPUT_BOX]: Bound.NONE,
  [WINDOW_METHOD.SHOW_INFORMATION_MESSAGE]: Bound.NONE,
  [WINDOW_METHOD.SHOW_WARNING_MESSAGE]: Bound.NONE,
  [WINDOW_METHOD.SHOW_ERROR_MESSAGE]: Bound.NONE,
  [WINDOW_METHOD.SHOW_OPEN_DIALOG]: Bound.NONE,
  [WINDOW_METHOD.SHOW_SAVE_DIALOG]: Bound.NONE,
  [WINDOW_METHOD.WITH_PROGRESS]: Bound.NONE,
  [WINDOW_METHOD.ACTIVE_TEXT_EDITOR]: Bound.NONE,
  // An opened file's text can be read back through the editor
  [WINDOW_METHOD.SHOW_TEXT_DOCUMENT]: Bound.FILES,
  [WINDOW_METHOD.SHOW_WORKSPACE_FOLDER_PICK]: Bound.NONE,
  [WINDOW_METHOD.ACTIVE_COLOR_THEME]: Bound.NONE,
  [WINDOW_METHOD.LANGUAGE]: Bound.NONE,
  [WINDOW_METHOD.APP_NAME]: Bound.NONE,
  [WINDOW_METHOD.UI_KIND]: Bound.NONE,
  [WINDOW_METHOD.READ_CLIPBOARD]: Bound.NONE,
  [WINDOW_METHOD.WRITE_CLIPBOARD]: Bound.NONE,
  [WINDOW_METHOD.OPEN_EXTERNAL]: Bound.NONE
} as const satisfies Record<Exclude<WindowMethod, ScopedMethod>, (typeof Bound)[keyof typeof Bound]>;

/** What `env.openExternal` opens unless the allowance says otherwise. */
const DEFAULT_EXTERNAL_SCHEMES = ["https", "mailto"] as const;

/** Schemes that run code or reach local files, which no allowance opens. */
const FORBIDDEN_SCHEMES = new Set(["command", "data", "file", "javascript", "vbscript"]);

/** A value and the scopes that may cover it, with what separates a scope from what lies below it. */
interface Coverage {
  value: string;
  scopes?: readonly string[] | undefined;
  separator: string;
}

/** Whether `env.openExternal` may open a URI of `scheme` under `allow`. */
export function isSchemeAllowed({ allow, scheme }: { allow: WindowAllowance; scheme: string }) {
  const name = scheme.toLowerCase();
  const schemes: readonly string[] = allow.externalSchemes ?? DEFAULT_EXTERNAL_SCHEMES;
  return !FORBIDDEN_SCHEMES.has(name) && schemes.some(allowed => allowed.toLowerCase() === name);
}

/** Whether `value` is one of `scopes` or lies below one. */
function isCovered({ value, scopes = [], separator }: Coverage) {
  return scopes.some(scope => value === scope || value.startsWith(`${scope}${separator}`));
}

/** Reading, or writing with the lists that say so. */
interface Access {
  allow: WindowAllowance;
  isWrite?: boolean;
}

function settingRefusal({ allow, setting, isWrite = false }: Access & { setting: string }) {
  const isAllowed = isCovered({
    value: setting,
    scopes: isWrite ? allow.writableConfiguration : allow.configuration,
    separator: "."
  });
  return isAllowed ? undefined : `The page may not ${isWrite ? "write" : "read"} the setting "${setting}"`;
}

/** `path` has passed the path schema, so its leading names say where it leads. */
function pathRefusal({ allow, path, isWrite = false }: Access & { path: string }) {
  const scopes = isWrite ? allow.writableFiles : allow.files;
  const isAllowed =
    scopes?.includes("") ||
    isCovered({
      value: path,
      scopes,
      separator: "/"
    });
  return isAllowed ? undefined : `The page may not ${isWrite ? "write" : "read"} "${path}"`;
}

/** Why `allow` refuses `call`, or `undefined` when it allows it. */
export function refusalOf({ allow, call }: { allow: WindowAllowance; call: WindowCall }) {
  switch (call.method) {
    case WINDOW_METHOD.EXECUTE_COMMAND: {
      const { command } = call.args;
      return allow.commands?.includes(command) ? undefined : `The page may not run the command "${command}"`;
    }

    case WINDOW_METHOD.GET_CONFIGURATION:
      return settingRefusal({
        allow,
        setting: call.args.setting
      });
    case WINDOW_METHOD.UPDATE_CONFIGURATION:
      return settingRefusal({
        allow,
        setting: call.args.setting,
        isWrite: true
      });
    case WINDOW_METHOD.READ_FILE:
    case WINDOW_METHOD.READ_DIRECTORY:
    case WINDOW_METHOD.STAT:
      return pathRefusal({
        allow,
        path: call.args.path
      });
    case WINDOW_METHOD.WRITE_FILE:
    case WINDOW_METHOD.CREATE_DIRECTORY:
    case WINDOW_METHOD.DELETE:
      return pathRefusal({
        allow,
        path: call.args.path,
        isWrite: true
      });
    case WINDOW_METHOD.FETCH: {
      const { origin } = new URL(call.args.url);
      return allow.fetchOrigins?.includes(origin) === true ? undefined : `The page may not fetch from "${origin}"`;
    }

    case WINDOW_METHOD.RENAME:
    case WINDOW_METHOD.COPY:
      // Both ends are written: a move removes the source, a copy makes the target
      return (
        pathRefusal({
          allow,
          path: call.args.path,
          isWrite: true
        }) ??
        pathRefusal({
          allow,
          path: call.args.to,
          isWrite: true
        })
      );
    default: {
      if (!allow.methods?.includes(call.method)) {
        return `The page may not call ${call.method}`;
      }

      if (NAMED_METHODS[call.method] !== Bound.FILES) {
        return undefined;
      }

      // A method bound to the files that names none is refused
      return "path" in call.args
        ? pathRefusal({
            allow,
            path: call.args.path
          })
        : `The page may not call ${call.method} without a path`;
    }
  }
}

/** Why `allow` refuses `subscription`, or `undefined` when it allows it. */
export function subscriptionRefusalOf({
  allow,
  subscription
}: {
  allow: WindowAllowance;
  subscription: WindowSubscription;
}) {
  if (subscription.event === WINDOW_EVENT.CHANGE_CONFIGURATION) {
    return subscription.settings
      .map(setting =>
        settingRefusal({
          allow,
          setting
        })
      )
      .find(refusal => refusal !== undefined);
  }

  if (subscription.event === WINDOW_EVENT.WATCH_FILES) {
    return pathRefusal({
      allow,
      path: subscription.path
    });
  }

  const { event } = subscription;
  return allow.events?.includes(event) ? undefined : `The page may not subscribe to ${event}`;
}
