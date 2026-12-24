// `path` for a web worker, which has none: Node's POSIX `path`, with `/` as the working folder since a worker has no
// current directory. Answers an extension's `import "path"` and `import "path/posix"` in a web bundle

const SEPARATOR = "/";
const CURRENT = ".";
const PARENT = "..";
const DELIMITER = ":";

/** The segments with `.` and empty ones dropped and `..` applied; a relative path keeps the `..` it cannot apply. */
function applySegments({ segments, isAbsoluteFile }: { segments: string[]; isAbsoluteFile: boolean }) {
  const kept: string[] = [];
  for (const segment of segments) {
    if (segment === "" || segment === CURRENT) {
      continue;
    }

    const canGoUp = kept.length > 0 && kept.at(-1) !== PARENT;
    const isGoingUp = segment === PARENT && canGoUp;
    const isDropped = segment === PARENT && isAbsoluteFile && !canGoUp;
    if (isGoingUp) {
      kept.pop();
    } else if (!isDropped) {
      kept.push(segment);
    }
  }

  return kept.join(SEPARATOR);
}

/** The path with `.` and `..` resolved and empty segments dropped, a trailing separator kept. */
export function normalize(file: string) {
  if (file === "") {
    return CURRENT;
  }

  const isAbsoluteFile = isAbsolute(file);
  const joined = applySegments({
    segments: file.split(SEPARATOR),
    isAbsoluteFile
  });
  const body = joined === "" && !isAbsoluteFile ? CURRENT : joined;
  const isTrailingKept = file.endsWith(SEPARATOR) && joined !== "";
  const withTrailing = isTrailingKept ? `${body}${SEPARATOR}` : body;
  return isAbsoluteFile ? `${SEPARATOR}${withTrailing}` : withTrailing;
}

/** Whether the path starts at the root. */
export function isAbsolute(file: string) {
  return file.startsWith(SEPARATOR);
}

/** The parts as one normalized path; `.` for none. */
export function join(...parts: string[]) {
  const given = parts.filter(part => part !== "");
  return given.length === 0 ? CURRENT : normalize(given.join(SEPARATOR));
}

/** The parts as an absolute path, from the right until one is absolute, else from the root. */
export function resolve(...parts: string[]) {
  let resolved = "";
  for (const part of parts.toReversed()) {
    if (part === "") {
      continue;
    }

    resolved = resolved === "" ? part : `${part}${SEPARATOR}${resolved}`;

    if (isAbsolute(part)) {
      break;
    }
  }

  const isRooted = isAbsolute(resolved);
  const absolute = normalize(isRooted ? resolved : `${SEPARATOR}${resolved}`);
  const hasTrailing = absolute.length > 1 && absolute.endsWith(SEPARATOR);
  return hasTrailing ? absolute.slice(0, -1) : absolute;
}

function withoutTrailingSeparators(file: string) {
  let end = file.length;
  while (end > 1 && file[end - 1] === SEPARATOR) {
    end--;
  }

  return file.slice(0, end);
}

/** The folder part of a path. */
export function dirname(file: string) {
  const trimmed = withoutTrailingSeparators(file);
  const last = trimmed.lastIndexOf(SEPARATOR);
  if (last === -1) {
    return CURRENT;
  }

  return last === 0 ? SEPARATOR : withoutTrailingSeparators(trimmed.slice(0, last));
}

/** The last segment of a path, without `extension` when it ends with it. */
export function basename(file: string, extension?: string) {
  const trimmed = withoutTrailingSeparators(file);
  const name = trimmed === SEPARATOR ? "" : trimmed.slice(trimmed.lastIndexOf(SEPARATOR) + 1);
  const canStrip = extension !== undefined && extension !== "" && name.endsWith(extension) && name !== extension;
  return canStrip ? name.slice(0, -extension.length) : name;
}

/** The extension of the last segment, with its dot; none for a dotfile or no dot. */
export function extname(file: string) {
  const name = basename(file);
  const dot = name.lastIndexOf(".");
  const hasExtension = dot > 0 && name !== PARENT;
  return hasExtension ? name.slice(dot) : "";
}

/** The path that leads from `from` to `to`, both taken as absolute. */
export function relative(from: string, to: string) {
  const fromParts = resolve(from).split(SEPARATOR).filter(Boolean);
  const toParts = resolve(to).split(SEPARATOR).filter(Boolean);
  let shared = 0;
  while (shared < fromParts.length && shared < toParts.length && fromParts[shared] === toParts[shared]) {
    shared++;
  }

  return [...fromParts.slice(shared).map(() => PARENT), ...toParts.slice(shared)].join(SEPARATOR);
}

/** The parts of a path. */
export function parse(file: string) {
  const root = isAbsolute(file) ? SEPARATOR : "";
  const base = basename(file);
  const extension = extname(file);
  const folder = dirname(file);
  const hasFolder = file.includes(SEPARATOR) && withoutTrailingSeparators(file) !== base;
  return {
    root,
    dir: hasFolder ? folder : root,
    base,
    ext: extension,
    name: extension === "" ? base : base.slice(0, -extension.length)
  };
}

/** A path from parts, as `parse` gives them. */
export function format({ dir, root, base, name, ext }: Partial<ReturnType<typeof parse>>) {
  const folder = dir ?? root ?? "";
  const file = base ?? `${name ?? ""}${ext ?? ""}`;
  if (folder === "") {
    return file;
  }

  return folder === root ? `${folder}${file}` : `${folder}${SEPARATOR}${file}`;
}

/** A POSIX path has no namespace form. */
export function toNamespacedPath(file: string) {
  return file;
}

export { DELIMITER as delimiter, SEPARATOR as sep };

const members = {
  normalize,
  isAbsolute,
  join,
  resolve,
  dirname,
  basename,
  extname,
  relative,
  parse,
  format,
  toNamespacedPath,
  sep: SEPARATOR,
  delimiter: DELIMITER
};
type Members = typeof members;

/** Node's `path.posix`, which has itself as `posix` too. */
interface Posix extends Members {
  posix: Posix;
}

export const posix: Posix = {
  ...members,
  get posix() {
    return posix;
  }
};
export default posix;
