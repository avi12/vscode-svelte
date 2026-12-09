import { EXPLICIT_MEMBERS } from "#webview/api/denylist.ts";
// What a page may reach through the generic api. Nothing is allowed unless the extension names it
import { MEMBERS } from "#webview/api/members.ts";
import type { ApiMember } from "#webview/api/members.ts";

/** What a page may reach of the whole `vscode` module; everything left out is refused. */
export interface ApiAllowance {
  /**
   * Namespaces opened whole, such as `"window"`: every member of the table that is serialisable and not refused for
   * every page. Proposed members and the ones that read files and documents are never covered this way.
   */
  namespaces?: readonly string[];
  /** Single members by path, such as `"workspace.openTextDocument"`: the only way to open a proposed member or one of those. */
  members?: readonly string[];
}

/** Why the generic api refuses `path`, or the member when it may run. */
export function resolveMember({ allow, path }: { allow: ApiAllowance | undefined; path: string }) {
  const entry = MEMBERS.get(path);
  if (entry === undefined) {
    return { refusal: `The VS Code API has no member ${path}` };
  }

  if (entry.denial !== undefined) {
    return { refusal: entry.denial };
  }

  return isOpen({
    allow,
    entry
  })
    ? { member: entry }
    : { refusal: `The page may not use ${path}` };
}

function isOpen({ allow, entry }: { allow: ApiAllowance | undefined; entry: ApiMember }) {
  if (allow?.members?.includes(entry.path)) {
    return true;
  }

  const isExplicit = entry.member.proposal !== undefined || EXPLICIT_MEMBERS.includes(entry.path);
  return !isExplicit && allow?.namespaces?.includes(entry.namespace) === true;
}
