// What a page may ask of the host. Nothing is allowed unless the extension names it
import { WINDOW_METHOD } from "#webview/window/protocol.ts";
import type { WindowCall, WindowMethod } from "#webview/window/protocol.ts";

/** What a page may call through `vscode-svelte/window`; everything left out is refused. */
export interface WindowAllowance {
  /** The calls the page may make. `commands.executeCommand` is allowed through `commands` instead. */
  methods?: readonly Exclude<WindowMethod, typeof WINDOW_METHOD.EXECUTE_COMMAND>[];
  /** The command ids `commands.executeCommand` may run. The page chooses their arguments: treat those as untrusted. */
  commands?: readonly string[];
  /** The URI schemes `env.openExternal` may open; `https` and `mailto` when omitted. */
  externalSchemes?: readonly string[];
}

/** What `env.openExternal` opens unless the allowance says otherwise. */
const DEFAULT_EXTERNAL_SCHEMES = ["https", "mailto"] as const;

/** Schemes that run code or reach local files, which no allowance opens. */
const FORBIDDEN_SCHEMES = new Set(["command", "data", "file", "javascript", "vbscript"]);

/** Whether `env.openExternal` may open a URI of `scheme` under `allow`. */
export function isSchemeAllowed({ allow, scheme }: { allow: WindowAllowance; scheme: string }) {
  const name = scheme.toLowerCase();
  const schemes: readonly string[] = allow.externalSchemes ?? DEFAULT_EXTERNAL_SCHEMES;
  return !FORBIDDEN_SCHEMES.has(name) && schemes.some(allowed => allowed.toLowerCase() === name);
}

/** Why `allow` refuses `call`, or `undefined` when it allows it. */
export function refusalOf({ allow, call }: { allow: WindowAllowance; call: WindowCall }) {
  if (call.method === WINDOW_METHOD.EXECUTE_COMMAND) {
    const { command } = call.args;
    return allow.commands?.includes(command) ? undefined : `The page may not run the command "${command}"`;
  }

  return allow.methods?.includes(call.method) ? undefined : `The page may not call ${call.method}`;
}
