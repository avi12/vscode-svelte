// What the dev server does for the staged extension a web extension host runs: its companions' plan, and the
// profile's list of installed extensions, which a web worker cannot reach
import { readFileSync, unwatchFile, watchFile } from "node:fs";
import { utimes } from "node:fs/promises";
import path from "node:path";

import * as z from "zod";
import * as mini from "zod/mini";

import { changeList, readList } from "#runtime/companions/extensions/extensions-list.ts";
import { ASSETS_FILE, BUNDLES_FILE, HOT_FOLDER, LIST_FILE, PLAN_PATH } from "#runtime/companions/files.ts";
import { POLL_MILLISECONDS } from "#runtime/companions/poll-file.ts";
import { provideZod } from "#runtime/shared/zod/instance.ts";

/** Where `vscode-dev` staged the extension, and the folder of the installed extensions. */
export const stageSchema = z.object({
  folder: z.string(),
  extensionsDir: z.string()
});
/** What {@link stageSchema} parses. */
export type Stage = z.infer<typeof stageSchema>;

const entriesSchema = z.array(z.looseObject({ identifier: z.looseObject({ id: z.string() }) }));
const filesSchema = z.array(z.string());

const announcedSchema = z.object({ files: z.array(z.string()) });

function watchAnnounced({ file, onFiles }: { file: string; onFiles: (files: string[]) => void }) {
  function listener() {
    try {
      onFiles(announcedSchema.parse(JSON.parse(readFileSync(file, "utf8"))).files);
    } catch {
      // Not there yet, or half written, which a later look reads whole
    }
  }
  watchFile(file, { interval: POLL_MILLISECONDS }, listener);
  return () => unwatchFile(file, listener);
}

/**
 * Calls `onBundles` with the bundles `vscode-dev` names as new, and `onAssets` with the files the host modules may
 * read that it copied; returns what stops that.
 */
export function watchStaged({
  stage,
  onBundles,
  onAssets
}: {
  stage: Stage;
  onBundles: (files: string[]) => void;
  onAssets: (files: string[]) => void;
}) {
  const stops = [[BUNDLES_FILE, onBundles] as const, [ASSETS_FILE, onAssets] as const].map(([name, onFiles]) =>
    watchAnnounced({
      file: path.join(stage.folder, HOT_FOLDER, name),
      onFiles
    })
  );
  return () => {
    for (const stop of stops) {
      stop();
    }
  };
}

/** Answers the loader's requests about the companions of `stage`. */
export function companionRoutes(stage: () => Stage) {
  // The runtime's reading of the list checks it with the zod its host provides
  provideZod(mini);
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
