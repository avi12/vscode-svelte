import { execFile } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { isSizes, type Sizes } from "./baseline.ts";
import { countCodeLines } from "./count-lines.ts";
import { isMeasuredPath } from "./source-files.ts";

const REPOSITORY = new URL("../../", import.meta.url);
export const BASELINE_PATH = "scripts/file-size-baseline.json";
const BASELINE_FILE = new URL(BASELINE_PATH, REPOSITORY);
const JSON_INDENT = 2;
const GIT_OUTPUT_LIMIT_BYTES = 64 * 1024 * 1024;
// Under the lowest default limit of open files (macOS, 256)
const CONCURRENT_READS = 64;
const MISSING_FILE_CODE = "ENOENT";

/** The size of one file, or nothing when git lists it but it is no longer on disk. */
async function measureFile(path: string) {
  try {
    const text = await readFile(new URL(path, REPOSITORY), "utf8");
    return countCodeLines({
      path,
      text
    });
  } catch (error) {
    const isMissing = error instanceof Error && "code" in error && error.code === MISSING_FILE_CODE;
    if (isMissing) {
      return undefined;
    }

    throw error;
  }
}

/** The code line count of every measured file, tracked or not yet added. */
export async function measureSources() {
  const { stdout } = await promisify(execFile)(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"],
    {
      cwd: fileURLToPath(REPOSITORY),
      maxBuffer: GIT_OUTPUT_LIMIT_BYTES
    }
  );
  const queue = stdout.split("\0").filter(isMeasuredPath).values();
  // The readers share one iterator, which hands each path to exactly one of them
  const readers = Array.from(
    {
      length: CONCURRENT_READS
    },
    async () => {
      const measured: [string, number][] = [];
      for (const path of queue) {
        const size = await measureFile(path);
        if (size !== undefined) {
          measured.push([path, size]);
        }
      }
      return measured;
    }
  );
  const measured = await Promise.all(readers);
  return Object.fromEntries(measured.flat());
}

/** The recorded sizes; throws when the file is not a record of sizes. */
export async function readBaseline() {
  const baseline: unknown = JSON.parse(await readFile(BASELINE_FILE, "utf8"));
  if (!isSizes(baseline)) {
    throw new Error(`${BASELINE_PATH} is malformed: expected positive line counts by path`);
  }

  return baseline;
}

/** Writes the sizes largest first, whole or not at all, so a concurrent run never reads half a file. */
export async function writeBaseline(baseline: Sizes) {
  const largestFirst = Object.fromEntries(
    Object.entries(baseline).toSorted(([pathA, sizeA], [pathB, sizeB]) => sizeB - sizeA || pathA.localeCompare(pathB))
  );
  const partial = new URL(`${BASELINE_FILE.href}.${process.pid}.partial`);
  await writeFile(partial, `${JSON.stringify(largestFirst, null, JSON_INDENT)}\n`);
  await rename(partial, BASELINE_FILE);
}
