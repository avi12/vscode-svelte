// What the runtime asks of `path` in a web worker, where every path is a module id: absolute, with `/`

/**
 *
 */
export function resolve(file: string) {
  return file.replaceAll("\\", "/");
}

/**
 * `path.relative`, for a file below `from`.
 * @param given - Where from, then what
 */
export function relative(...given: any[]): string {
  const [from, to] = given;
  return to.startsWith(`${from}/`) ? to.slice(from.length + 1) : to;
}

/**
 *
 */
export function basename(file: string) {
  return file.slice(file.lastIndexOf("/") + 1);
}

export const sep = "/";
export const join = (...parts: string[]) => parts.join("/");

export default {
  sep,
  resolve,
  relative,
  basename,
  join
};
