// The real ends of the reporter: the feed's files under the extension folder, and a notification that stays up until
// the next good batch takes it down

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type * as vscodeTypes from "vscode";

import { createProblemFeed } from "./feed.ts";
import type { FeedStore, RaisedProblem } from "./feed.ts";
import { createReporter } from "./reporter.ts";

/** Where the feed lives, beside the sandbox profile and git-ignored with it. */
const FEED_FOLDER = [".vscode-svelte", "dev"];

/** The feed's files on disk. */
export function diskStore(root: string) {
  const folder = path.join(root, ...FEED_FOLDER);
  const store: FeedStore = {
    append(file, line) {
      mkdirSync(folder, { recursive: true });
      appendFileSync(path.join(folder, file), `${line}\n`);
    },
    replace(file, content) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, file), content);
    },
    read(file) {
      try {
        return readFileSync(path.join(folder, file), "utf8");
      } catch {
        return undefined;
      }
    }
  };
  return store;
}

/** What the notification asks of VS Code. */
interface NotifyApi {
  window: Pick<typeof vscodeTypes.window, "withProgress">;
  /** `ProgressLocation.Notification`, read when a problem is shown */
  location: () => vscodeTypes.ProgressLocation;
}

/**
 * A notification that holds a progress window open until it is taken down, which is the only notification VS Code lets
 * a program close.
 */
export function showUntilHidden({ vscode, problem }: { vscode: NotifyApi; problem: RaisedProblem }) {
  const held = Promise.withResolvers<void>();
  void vscode.window.withProgress(
    {
      location: vscode.location(),
      title: `${problem.title}: ${problem.detail.split("\n")[0] ?? ""}`
    },
    () => held.promise
  );
  return held.resolve;
}

/** The reporter over the extension folder's feed and VS Code's notifications. */
export function createRealReporter({ root, vscode }: { root: string; vscode: NotifyApi }) {
  const feed = createProblemFeed({
    plugin: root,
    store: diskStore(root),
    now: () => new Date()
  });
  return createReporter({
    ...feed,
    show: problem =>
      showUntilHidden({
        vscode,
        problem
      })
  });
}
