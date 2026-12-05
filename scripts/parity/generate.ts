// Writes PARITY.md: `node scripts/parity/generate.ts`. With `--check` it writes nothing and fails on every problem
import { readFileSync, writeFileSync } from "node:fs";

import { buildModel } from "./model.ts";
import { problemsOf } from "./problems.ts";
import { renderParity } from "./render.ts";

// From the working directory, which is the repository's root
const OUTPUT = "PARITY.md";
const CHECK_FLAG = "--check";

/** Line endings and table padding are the formatter's to choose. */
function unpadded(markdown: string) {
  return markdown.replace(/[ \t\r]+/g, "").replace(/-{3,}/g, "---");
}

if (import.meta.main) {
  const model = buildModel();
  const problems = problemsOf(model);
  const parity = renderParity(model);
  if (!process.argv.includes(CHECK_FLAG)) {
    writeFileSync(OUTPUT, parity);
  } else if (unpadded(readFileSync(OUTPUT, "utf8")) !== unpadded(parity)) {
    problems.push(`${OUTPUT} is out of date: run node scripts/parity/generate.ts`);
  }

  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  }
}
