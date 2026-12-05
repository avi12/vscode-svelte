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

      // An opened file's text can be read back through the editor, so opening is bound to the readable files
      return call.method === WINDOW_METHOD.SHOW_TEXT_DOCUMENT
        ? pathRefusal({
            allow,
            path: call.args.path
          })
        : undefined;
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
