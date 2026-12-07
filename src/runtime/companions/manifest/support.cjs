// @ts-check
// Whether the extension's code runs in this window, as VS Code would decide for the manifest as it is now: not in an
// untrusted or virtual workspace it does not support, and not once it was renamed, which another extension runs
"use strict";

/** The scheme of a workspace folder on disk; a workspace of none of them is a virtual one. */
const FILE_SCHEME = "file";

/**
 * Why the entrypoints do not run, nothing when they do.
 * @param {object} given
 * @param {typeof import("vscode")} given.vscode
 * @param {{ manifest?: Record<string, unknown>, successor?: { id: string } } | undefined} given.plan
 * @returns {string | undefined}
 */
function blockedReason({ vscode, plan }) {
  if (plan?.successor) {
    return `it is now ${plan.successor.id}`;
  }

  const capabilities = Object(plan?.manifest?.["capabilities"]);
  const isUntrusted = capabilities.untrustedWorkspaces?.supported === false && vscode.workspace?.isTrusted === false;
  if (isUntrusted) {
    return "it does not support untrusted workspaces";
  }

  const virtual = capabilities.virtualWorkspaces;
  const folders = vscode.workspace?.workspaceFolders ?? [];
  const isVirtual = folders.length > 0 && folders.every(({ uri }) => uri.scheme !== FILE_SCHEME);
  const isVirtualRefused = isVirtual && (virtual === false || virtual?.supported === false);
  return isVirtualRefused ? "it does not support virtual workspaces" : undefined;
}

module.exports = { blockedReason };
