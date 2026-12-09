// Ratchet against bloated files: counts the non-test, non-blank, non-comment lines of every source file and fails when a
// file over the limit is new or has grown past the size recorded in the baseline.
// Usage: bun run lint:size [--update | --init]. --update only ever lowers the baseline; --init writes the first one
// from the current tree.

import { FILE_SIZE_LIMIT, judgeSizes, offendersOf, tightenBaseline, Verdict } from "./file-size/baseline.ts";
import { BASELINE_PATH, measureSources, readBaseline, writeBaseline } from "./file-size/files.ts";

const Flag = {
  UPDATE: "--update",
  INIT: "--init"
} as const;

async function checkFileSizes(flags: string[]) {
  if (flags.includes(Flag.INIT)) {
    await writeBaseline(offendersOf(await measureSources()));
    console.log(`Wrote ${BASELINE_PATH}`);
    return;
  }

  const [sizes, baseline] = await Promise.all([measureSources(), readBaseline()]);
  if (flags.includes(Flag.UPDATE)) {
    await writeBaseline(
      tightenBaseline({
        sizes,
        baseline
      })
    );
    console.log(`Tightened ${BASELINE_PATH}`);
    return;
  }

  const findings = judgeSizes({
    sizes,
    baseline
  });
  for (const { path, size, recorded, verdict } of findings) {
    if (verdict === Verdict.SHRUNK) {
      console.log(
        `shrunk: ${path} is ${size} lines (baseline ${recorded}) - tighten with: bun run lint:size ${Flag.UPDATE}`
      );
      continue;
    }

    const allowed = recorded ?? FILE_SIZE_LIMIT;
    console.error(
      `${path}: ${size} lines of non-test code, allowed ${allowed} - split it by concern into a semantic subfolder`
    );
    process.exitCode = 1;
  }
}

await checkFileSizes(process.argv.slice(2));
