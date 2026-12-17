// The problem feed of `dev`, in the shape intellij-svelte's `problem-feed` crate writes: one JSON line per event in
// `<extension>/.vscode-svelte/dev/problems.jsonl`, so a coding agent reads what the notification shows. A `recovered`
// line of the same key (plugin, source, cause) says the problem went away

/** What raised a problem. */
export const ProblemSource = {
  HOST_SWAP: "host-swap",
  SVELTE_HOT: "svelte-hot",
  APP: "app"
} as const;
/** One of the sources. */
export type ProblemSource = (typeof ProblemSource)[keyof typeof ProblemSource];

/** Who a problem is the news of. */
export const ProblemCause = {
  /** An error in the developer's own sources, which the next good build supersedes. */
  TRANSIENT: "transient",
  HELD: "held",
  INTERNAL: "internal",
  ADVICE: "advice"
} as const;
/** One of the causes. */
export type ProblemCause = (typeof ProblemCause)[keyof typeof ProblemCause];

/** How an edit reached the running extension. */
export const AppliedKind = {
  UPDATE: "update",
  RESTART: "restart",
  SWAP: "swap",
  DESCRIPTOR: "descriptor"
} as const;
/** One of the kinds. */
export type AppliedKind = (typeof AppliedKind)[keyof typeof AppliedKind];

/** The files of the feed, under the extension's `.vscode-svelte/dev` folder. */
export const FEED_FILES = {
  PROBLEMS: "problems.jsonl",
  LAST_APPLIED: "last-applied.json",
  RECENT_APPLIED: "recent-applied.json"
} as const;

/** How many records the recent file keeps. */
const RECENT_LIMIT = 8;

/** What the feed writes through: files, so a test can hold them in memory. */
export interface FeedStore {
  /** Adds a line to the end of a file. */
  append(file: string, line: string): void;
  /** Replaces a file's whole content. */
  replace(file: string, content: string): void;
  /** A file's content, or nothing when it is not there. */
  read(file: string): string | undefined;
}

/** One problem raised. */
export interface RaisedProblem {
  source: ProblemSource;
  cause: ProblemCause;
  title: string;
  detail: string;
  file?: string | undefined;
}

/**
 * Writes the feed.
 * @example
 *   const feed = createProblemFeed({ plugin: root, store, now: () => new Date() });
 *   feed.raise({ source: ProblemSource.SVELTE_HOT, cause: ProblemCause.TRANSIENT, title: "Build error", detail });
 */
export function createProblemFeed({ plugin, store, now }: { plugin: string; store: FeedStore; now: () => Date }) {
  function write({ state, problem }: { state: "raised" | "recovered"; problem: RaisedProblem }) {
    const isError = problem.cause === ProblemCause.TRANSIENT || problem.cause === ProblemCause.INTERNAL;
    store.append(
      FEED_FILES.PROBLEMS,
      JSON.stringify({
        time: now().toISOString(),
        plugin,
        source: problem.source,
        severity: isError ? "error" : "warning",
        cause: problem.cause,
        title: problem.title,
        detail: problem.detail,
        ...(problem.file === undefined ? {} : { file: problem.file }),
        state
      })
    );
  }

  return {
    /** The problem stands from now on. */
    raise(problem: RaisedProblem) {
      write({
        state: "raised",
        problem
      });
    },
    /** The problem of the same key went away. */
    recover(problem: RaisedProblem) {
      write({
        state: "recovered",
        problem
      });
    },
    /** What was applied, as the proof that an edit arrived. */
    applied({ kind, summary }: { kind: AppliedKind; summary: string }) {
      const record = {
        time: now().toISOString(),
        kind,
        summary
      };
      store.replace(FEED_FILES.LAST_APPLIED, JSON.stringify(record));
      const recent: unknown[] = JSON.parse(store.read(FEED_FILES.RECENT_APPLIED) ?? "[]");
      store.replace(FEED_FILES.RECENT_APPLIED, JSON.stringify([...recent, record].slice(-RECENT_LIMIT)));
      return `applied ${summary}`;
    }
  };
}
