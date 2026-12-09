// The pure parts of a module id: a path with forward slashes, and an id split into its file and query

/**
 *
 */
export function slashed(file: string) {
  return file.replaceAll("\\", "/");
}

/** @returns The part before the first `?` and the part after it */
export function splitQuery(id: string): [string, string] {
  const start = id.indexOf("?");
  return start < 0 ? [id, ""] : [id.slice(0, start), id.slice(start + 1)];
}
