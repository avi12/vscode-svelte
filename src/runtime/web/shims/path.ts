// What the runtime asks of `path` in a web worker, where every path is a module id: absolute, with `/`

// What the runtime asks of `path.posix` is of paths from the extension folder
export { posix } from "./node-path.ts";

/** The path as it is, since the web host has only absolute paths. */
export function resolve(file: string) {
  return file.replaceAll("\\", "/");
}

/**
 * `path.relative`, for a file below `from`.
 * @param pair - Where from, then what
 */
export function relative(...[from, to]: [from: string, to: string]) {
  return to.startsWith(`${from}/`) ? to.slice(from.length + 1) : to;
}

/** The last segment of a path. */
export function basename(file: string) {
  return file.slice(file.lastIndexOf("/") + 1);
}

const SEPARATOR = "/";
export { SEPARATOR as sep };

/** The parts as one path. */
export function join(...parts: string[]) {
  return parts.join(SEPARATOR);
}
