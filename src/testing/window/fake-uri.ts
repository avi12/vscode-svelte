import path from "node:path";

import type { Uri } from "vscode";

/** One object for each URI, so two of the same compare as equal, methods and all. */
const made = new Map<string, Uri>();

/** A file `Uri` as far as the page shell uses one; a webview resource prints with the `webview:` prefix. */
export function fakeUri({ filePath, prefix = "" }: { filePath: string; prefix?: string }) {
  const text = `${prefix}${filePath}`;
  const uri =
    made.get(text) ??
    createUri({
      filePath,
      prefix
    });
  made.set(text, uri);
  return uri;
}

function createUri({ filePath, prefix }: { filePath: string; prefix: string }) {
  const uri: Uri = {
    scheme: "file",
    authority: "",
    query: "",
    fragment: "",
    path: filePath,
    get fsPath() {
      return path.normalize(filePath.replace(/^\/(?=[A-Za-z]:)/, ""));
    },
    with: ({ path: changed = filePath }: { path?: string }) =>
      fakeUri({
        filePath: changed,
        prefix
      }),
    toString: () => `${prefix}${filePath}`,
    toJSON: () => `${prefix}${filePath}`
  };
  return uri;
}
