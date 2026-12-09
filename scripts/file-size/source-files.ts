export const SourceExtension = {
  TYPESCRIPT: ".ts",
  SVELTE: ".svelte",
  RUST: ".rs",
  CSS: ".css",
  COMMONJS: ".cjs",
  MODULE: ".mjs"
} as const;

const SOURCE_ROOTS = ["src/", "scripts/", "tooling/crates/"];
const SOURCE_EXTENSIONS = Object.values(SourceExtension);
// Test support, generated files and VS Code's vendored proposed API snapshot
const EXCLUDED_PATH_PARTS = ["/tests/", "src/testing/", ".generated.", "scripts/api/proposed/"];
const EXCLUDED_FILE_NAMES = ["tests.rs"];
const TEST_SUFFIX = ".test.ts";

/** Whether a repository path is non-test source the size limit applies to. */
export function isMeasuredPath(path: string) {
  const isUnderSourceRoot = SOURCE_ROOTS.some(root => path.startsWith(root));
  const hasSourceExtension = SOURCE_EXTENSIONS.some(extension => path.endsWith(extension));
  if (!isUnderSourceRoot || !hasSourceExtension) {
    return false;
  }

  const isTestFile = path.endsWith(TEST_SUFFIX) || EXCLUDED_FILE_NAMES.some(name => path.endsWith(`/${name}`));
  return !isTestFile && !EXCLUDED_PATH_PARTS.some(part => path.includes(part));
}
