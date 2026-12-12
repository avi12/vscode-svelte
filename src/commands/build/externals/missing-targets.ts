import { PLATFORM_TARGETS } from "#shared/native/platforms.ts";

/**
 * The published platforms a build holds no native files for: an extension packaged from it would not run there.
 *
 * @example
 *   missingTargets(["win32-x64"]); // the five others
 */
export function missingTargets(present: readonly string[]) {
  return PLATFORM_TARGETS.filter(target => !present.includes(target));
}

/** What {@link missingTargetsWarning} works on. */
interface MissingTargetsWarning {
  /** The packages with native files. */
  names: readonly string[];
  /** The platforms their files are for. */
  present: readonly string[];
}

/** The build warning naming the platforms that lack the native files and how to get them; none when none lack. */
export function missingTargetsWarning({ names, present }: MissingTargetsWarning) {
  const missing = missingTargets(present);
  if (names.length === 0 || missing.length === 0) {
    return [];
  }

  return [
    `${names.join(", ")}: native files only for ${present.join(", ")}, so the extension will not run on ${missing.join(", ")}; ` +
      "install the dependencies for each with `bun install --os <platform> --cpu <arch>`, or package per platform " +
      "with `vsce package --target <platform>-<arch>` on that platform"
  ];
}
