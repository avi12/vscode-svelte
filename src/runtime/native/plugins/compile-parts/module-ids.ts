// The pure parts of a module id: a path with forward slashes, and an id split into its file and query

/** A file path with forward slashes, as Vite writes ids. */
export function slashed(file: string) {
  return file.replaceAll("\\", "/");
}

/** A module id split into its path and its query. */
export function splitQuery(id: string) {
  const start = id.indexOf("?");
  return start < 0 ? ([id, ""] as const) : ([id.slice(0, start), id.slice(start + 1)] as const);
}
