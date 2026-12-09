// What the generic api never reaches, and why. The runtime check and the page's types read the same lists
import { WINDOW_EVENT, WINDOW_METHOD } from "#webview/window/schema/names.ts";

/**
 * Namespaces refused whole:
 * - `authentication` hands out sessions, which are access tokens
 * - `tasks` and `debug` start processes with the user's rights
 */
export const DENIED_NAMESPACES = ["authentication", "debug", "tasks"] as const;

const DENIED_NAMESPACE_NAMES: readonly string[] = DENIED_NAMESPACES;

/** Member names refused in every namespace, matched by what they contain (case-insensitive). */
export const DENIED_NAME_PARTS = [
  // A terminal runs commands and shows their output, secrets included
  "terminal",
  // `SecretStorage` and its kin keep credentials
  "secret"
] as const;

/**
 * Member names that start with these need a callback or a provider of code, which cannot cross as data: refused.
 * Types read this list too, so a page never sees a member that cannot work.
 */
export const DENIED_PREFIXES = ["register"] as const;

/**
 * Members the scoped window bridge answers, with a list of what the page may reach (`commands`, `configuration`,
 * `files`, ...). The generic api would skip those lists, so it refuses them: use `vscode-svelte/window`.
 */
export const SCOPED_MEMBERS: readonly string[] = [
  ...Object.values(WINDOW_METHOD),
  ...Object.values(WINDOW_EVENT),
  "commands.executeCommand",
  "commands.getCommands",
  "env.clipboard",
  "workspace.fs",
  "workspace.getConfiguration",
  "workspace.createFileSystemWatcher"
];

/**
 * Members that read or change files and documents without an allowance for them, so a namespace's allowance does not
 * cover them: the extension names each one in `members`.
 */
export const EXPLICIT_MEMBERS: readonly string[] = [
  "workspace.openTextDocument",
  "workspace.openNotebookDocument",
  "workspace.findFiles",
  "workspace.applyEdit",
  "workspace.save",
  "workspace.saveAs",
  "workspace.saveAll",
  "workspace.textDocuments",
  "workspace.notebookDocuments",
  "workspace.onDidChangeTextDocument",
  "workspace.onDidOpenTextDocument",
  "workspace.onWillSaveTextDocument",
  "workspace.onDidSaveTextDocument",
  "window.showNotebookDocument",
  "window.createWebviewPanel",
  "env.asExternalUri",
  "extensions.all",
  "extensions.getExtension"
];

/** Properties and methods of a handle that are never reachable: they lead to other extensions' code or to the prototype. */
export const DENIED_HANDLE_MEMBERS: readonly string[] = [
  "exports",
  "constructor",
  "__proto__",
  "prototype",
  "activate"
];

/** Names of live objects a handle is never made of (checked against the constructor's name). */
export const DENIED_HANDLE_TYPES = /terminal|task|secret|authentication|session/i;

/** The reason a member is refused for every page, or `undefined` when an allowance may open it. */
export function denialOf({ namespace, name }: { namespace: string; name: string }) {
  const path = `${namespace}.${name}`;
  if (DENIED_NAMESPACE_NAMES.includes(namespace)) {
    return `${namespace} is never reachable from a page`;
  }

  const lowered = name.toLowerCase();
  if (DENIED_NAME_PARTS.some(part => lowered.includes(part))) {
    return `${path} is never reachable from a page`;
  }

  if (DENIED_PREFIXES.some(prefix => name.startsWith(prefix))) {
    return `${path} needs a callback, which cannot cross to the host`;
  }

  if (SCOPED_MEMBERS.includes(path)) {
    return `${path} has its own allowance: use vscode-svelte/window`;
  }

  return undefined;
}

/** Whether a name of a handle's member is refused. */
export function isHandleMemberDenied(member: string) {
  const lowered = member.toLowerCase();
  return (
    member.startsWith("_") ||
    DENIED_HANDLE_MEMBERS.includes(member) ||
    DENIED_NAME_PARTS.some(part => lowered.includes(part))
  );
}
