// Whether the extension's code runs in this window, as VS Code would decide for the manifest as it is now: not in an
// untrusted or virtual workspace it does not support, and not once it was renamed, which another extension runs

import type * as vscodeTypes from "vscode";

/** The scheme of a workspace folder on disk; a workspace of none of them is a virtual one. */
import { membersOf } from "#runtime/shared/zod/shapes.ts";

const FILE_SCHEME = "file";

/** Why the entrypoints do not run, nothing when they do. */
export function blockedReason({
  vscode,
  plan
}: {
  vscode: typeof vscodeTypes;
  plan:
    | {
        manifest?: Record<string, unknown>;
        successor?: { id: string };
      }
    | undefined;
}) {
  if (plan?.successor) {
    return `it is now ${plan.successor.id}`;
  }

  const capabilities = membersOf(plan?.manifest?.["capabilities"]);
  const isUntrusted =
    membersOf(capabilities["untrustedWorkspaces"])["supported"] === false && vscode.workspace?.isTrusted === false;
  if (isUntrusted) {
    return "it does not support untrusted workspaces";
  }

  const virtual = capabilities["virtualWorkspaces"];
  const folders = vscode.workspace?.workspaceFolders ?? [];
  const isVirtual = folders.length > 0 && folders.every(({ uri }) => uri.scheme !== FILE_SCHEME);
  const isVirtualRefused = isVirtual && (virtual === false || membersOf(virtual)["supported"] === false);
  return isVirtualRefused ? "it does not support virtual workspaces" : undefined;
}
