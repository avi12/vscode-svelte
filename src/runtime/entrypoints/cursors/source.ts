// Where a cursor image is read from: the path a `url()` or a table names, relative to the document or the extension,
// or the `data:` URI itself
import type * as vscodeTypes from "vscode";
import type { TextDocument, Uri } from "vscode";

import { CursorImageKind } from "./image-info.ts";

const DATA_IMAGE = /^data:image\/(?<mime>[a-z+.-]+);base64,(?<payload>.+)$/iu;
const REMOTE = /^[a-z][a-z0-9+.-]*:/iu;
const SUFFIX = /[?#].*$/u;
const DATA_KINDS = new Map<string, CursorImageKind>([
  ["png", CursorImageKind.PNG],
  ["svg+xml", CursorImageKind.SVG],
  ["x-icon", CursorImageKind.CUR],
  ["vnd.microsoft.icon", CursorImageKind.CUR]
]);

/**
 * The image a `data:image/...;base64,` URL holds; `undefined` for any other text.
 *
 * @example
 * cursorImageKindOfData("data:image/png;base64,iVBORw0KGgo="); // { kind: "png", bytes: Uint8Array }
 */
export function cursorImageKindOfData(url: string) {
  const groups = DATA_IMAGE.exec(url)?.groups;
  const kind = DATA_KINDS.get(groups?.["mime"]?.toLowerCase() ?? "");
  if (!groups || !kind) {
    return undefined;
  }

  const binary = atob(groups["payload"] ?? "");
  return {
    kind,
    bytes: Uint8Array.from(binary, character => character.codePointAt(0) ?? 0)
  };
}

export const CursorOrigin = {
  EXTENSION: "extension",
  DOCUMENT: "document"
} as const;
/** What a path is relative to: the extension's folder for a table, the document's folder for a `url()`. */
export type CursorOrigin = (typeof CursorOrigin)[keyof typeof CursorOrigin];

/** The file a `url()` or a table entry names; `undefined` for a web address or a `data:` URI. */
export function cursorSourceUri({
  vscode,
  path,
  origin,
  document,
  extensionUri
}: {
  vscode: typeof vscodeTypes;
  path: string;
  origin: CursorOrigin;
  document: TextDocument;
  extensionUri: Uri;
}) {
  const clean = decodeURI(path.replace(SUFFIX, ""));
  const isDrive = /^[a-z]:[\\/]/iu.test(clean);
  const isFileName = isDrive || (origin === CursorOrigin.EXTENSION && clean.startsWith("/"));
  if (isFileName) {
    return vscode.Uri.file(clean);
  }

  const isFromRoot = clean.startsWith("/");
  if (isFromRoot) {
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    return folder ? vscode.Uri.joinPath(folder.uri, clean) : vscode.Uri.file(clean);
  }

  if (REMOTE.test(clean)) {
    return undefined;
  }

  const base = origin === CursorOrigin.EXTENSION ? extensionUri : vscode.Uri.joinPath(document.uri, "..");
  return vscode.Uri.joinPath(base, clean);
}
