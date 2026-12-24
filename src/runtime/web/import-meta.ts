// `import.meta` of a host module in the web worker, which has a URL and, as nothing there is a file, no path

const PATH_PROPERTIES = ["dirname", "filename", "resolve"] as const;

/** What a module that reads a path is told, in the words of a build (`commands/build/syntax/import-meta.ts`). */
function refusalOf({ id, property }: { id: string; property: string }) {
  return (
    `${id} reads import.meta.${property}, which only Node has: this bundle runs in a browser. Import ` +
    'the file itself, as text with { type: "text" } or by new URL("./file", import.meta.url), or let the ' +
    "extension read it from `context.extensionUri` with `vscode.workspace.fs`"
  );
}

/** The `import.meta` of the project module `id`: reading what only Node has throws, as it stops a build. */
export function importMetaOf(id: string) {
  const meta = {
    url: `file:///${id.replace(/^\//u, "")}`
  };
  for (const property of PATH_PROPERTIES) {
    Object.defineProperty(meta, property, {
      get() {
        throw new Error(
          refusalOf({
            id,
            property
          })
        );
      }
    });
  }
  return meta;
}
