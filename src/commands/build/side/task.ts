// What `vscode-dev` runs to bundle the entrypoints beside the host modules and pages: one request on standard input,
// the answer written to the file it names, and the process ends
import { writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";

import * as z from "zod";

import { loadConfig } from "#commands/load-config.ts";
import { sideEntriesSchema } from "#shared/side-entries.ts";

import { bundleSideEntries } from "./bundle.ts";

const requestSchema = z.object({
  root: z.string(),
  entries: sideEntriesSchema,
  answerFile: z.string(),
  isWeb: z.boolean()
});

/** Answers the one request and returns; a failure is printed and sets the exit code. */
export async function runBundleTask() {
  try {
    const { root, entries, answerFile, isWeb } = requestSchema.parse(JSON.parse(await text(process.stdin)));
    const answer = await bundleSideEntries({
      root,
      config: await loadConfig(root),
      entries,
      isDev: true,
      isWeb
    });
    writeFileSync(answerFile, JSON.stringify(answer));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
