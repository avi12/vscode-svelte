/** The first version a range such as `^1.90.0` or `>=1.90.0` names. */
const VERSION = /(\d+)\.(\d+)(?:\.(\d+))?/u;

function partsOf(text: string) {
  const [, major = "0", minor = "0", patch = "0"] = VERSION.exec(text) ?? [];
  return [Number(major), Number(minor), Number(patch)] as const;
}

/** The lowest version a range of `engines.vscode` takes, or `undefined` for one that names none, such as `*`. */
export function lowestVersionOf(range: string) {
  return VERSION.test(range) ? partsOf(range).join(".") : undefined;
}

/**
 * How two versions are ordered: below zero when `version` is older than `other`, zero when they are the same. What
 * follows the patch is not looked at.
 */
export function compareVersions({ version, other }: { version: string; other: string }) {
  const others = partsOf(other);
  for (const [index, part] of partsOf(version).entries()) {
    const difference = part - (others[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}
