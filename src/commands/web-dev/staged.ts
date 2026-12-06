// What the dev server does for the staged extension a web extension host runs: its companions' plan, and the
// profile's list of installed extensions, which a web worker cannot reach
import { readFileSync } from "node:fs";
import { utimes } from "node:fs/promises";
import path from "node:path";

import * as z from "zod";

import { changeList, readList } from "#runtime/companions/extensions-list.cjs";

/** In the staged folder. Must match `vscode-dev`. */
const PLAN_PATH = ["vscode-svelte-hot", "plan.json"];
const LIST_FILE = "extensions.json";

/** Where `vscode-dev` staged the extension, and the folder of the installed extensions. */
export const stageSchema = z.object({
  folder: z.string(),
  extensionsDir: z.string()
});
/** What {@link stageSchema} parses. */
export type Stage = z.infer<typeof stageSchema>;

const entriesSchema = z.array(z.looseObject({ identifier: z.looseObject({ id: z.string() }) }));
const filesSchema = z.array(z.string());

/** Answers the loader's requests about the companions of `stage`. */
export function companionRoutes(stage: () => Stage) {
  function list() {
    return path.join(stage().extensionsDir, LIST_FILE);
  }
  return {
    plan() {
      try {
        return readFileSync(path.join(stage().folder, ...PLAN_PATH), "utf8");
      } catch {
        return "";
      }
    },
    readList: () => readList(list()),
    async writeList(body: string) {
      const next = entriesSchema.parse(JSON.parse(body));
      await changeList({
        file: list(),
        change: () => next
      });
      return {};
    },
    /** Only files below the staged folder. */
    async touch(body: string) {
      const now = new Date();
      const files = filesSchema
        .parse(JSON.parse(body))
        .filter(file => !path.relative(stage().folder, file).startsWith(".."));
      await Promise.all(files.map(file => utimes(file, now, now)));
      return {};
    }
  };
}
