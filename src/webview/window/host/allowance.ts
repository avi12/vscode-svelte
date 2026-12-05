// What a page may ask of the host. Nothing is allowed unless the extension names it
import type { WindowCall } from "#webview/window/protocol.ts";
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";
import type { WindowEvent, WindowMethod } from "#webview/window/schema/names.ts";
import type { WindowSubscription } from "#webview/window/schema/workspace.ts";

/** The calls allowed by naming what they may reach, rather than the method. */
type ScopedMethod =
  | typeof WINDOW_METHOD.EXECUTE_COMMAND
  | typeof WINDOW_METHOD.GET_CONFIGURATION
  | typeof WINDOW_METHOD.READ_FILE
  | typeof WINDOW_METHOD.READ_DIRECTORY;

/** What a page may call through `vscode-svelte/window`; everything left out is refused. */
export interface WindowAllowance {
  /** The calls the page may make; those with a list of their own below are allowed through it instead. */
  methods?: readonly Exclude<WindowMethod, ScopedMethod>[];
  /** The events the page may subscribe to; `workspace.onDidChangeConfiguration` follows `configuration` instead. */
  events?: readonly Exclude<WindowEvent, typeof WINDOW_EVENT.CHANGE_CONFIGURATION>[];
  /** The command ids `commands.executeCommand` may run. The page chooses their arguments: treat those as untrusted. */
  commands?: readonly string[];
  /**
   * The settings the page may read and watch; each entry also covers the settings below it, as `editor` covers
   * `editor.fontSize`. Settings can hold secrets: name no more than the page shows.
   */
  configuration?: readonly string[];
  /**
   * The files and folders the page may read, list and (with `window.showTextDocument` in `methods`) open, relative to
   * any workspace folder; each covers what lies below it, and `""` the whole folder. Symbolic links are never followed.
   */
  files?: readonly string[];
  /** The URI schemes `env.openExternal` may open; `https` and `mailto` when omitted. */
  externalSchemes?: readonly string[];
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

function settingRefusal({ allow, setting }: { allow: WindowAllowance; setting: string }) {
  const isAllowed = isCovered({
    value: setting,
    scopes: allow.configuration,
    separator: "."
  });
  return isAllowed ? undefined : `The page may not read the setting "${setting}"`;
}

/** `path` has passed the path schema, so its leading names say where it leads. */
function pathRefusal({ allow, path }: { allow: WindowAllowance; path: string }) {
  const isAllowed =
    allow.files?.includes("") ||
    isCovered({
      value: path,
      scopes: allow.files,
      separator: "/"
    });
  return isAllowed ? undefined : `The page may not read "${path}"`;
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
    case WINDOW_METHOD.READ_FILE:
    case WINDOW_METHOD.READ_DIRECTORY:
      return pathRefusal({
        allow,
        path: call.args.path
      });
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

  const { event } = subscription;
  return allow.events?.includes(event) ? undefined : `The page may not subscribe to ${event}`;
}
