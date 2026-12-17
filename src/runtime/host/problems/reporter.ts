// What the swapper tells of a batch: a build error raises one problem that the next good batch recovers, and a good
// batch says what it applied. One problem stands at a time, so the notification and the feed never pile up

import { ProblemCause, ProblemSource } from "./feed.ts";
import type { AppliedKind, RaisedProblem } from "./feed.ts";

/** Where the reporter's news goes: the feed and the notification. */
export interface ProblemSink {
  raise(problem: RaisedProblem): void;
  recover(problem: RaisedProblem): void;
  applied(record: { kind: AppliedKind; summary: string }): string;
  /** Shows what stands and keeps it up; the returned function takes it down. */
  show(problem: RaisedProblem): () => void;
}

/**
 * Turns the end of each batch into news.
 * @example
 *   const reporter = createReporter(sink);
 *   reporter.batchEnded({ failures: ["lib/a.ts: Unexpected token"], applied: undefined });
 */
export function createReporter(sink: ProblemSink) {
  let standing:
    | {
        problem: RaisedProblem;
        hide: () => void;
      }
    | undefined;

  return {
    /**
     * Takes in what a batch left.
     * @param failures - What stays broken after the batch, one line each; empty when the batch was good
     * @param applied - What a good batch applied, for the feed and the console
     * @returns The console line of what was applied, if any
     */
    batchEnded({
      failures,
      applied
    }: {
      failures: string[];
      applied:
        | {
            kind: AppliedKind;
            summary: string;
          }
        | undefined;
    }) {
      if (failures.length > 0) {
        const problem: RaisedProblem = {
          source: ProblemSource.SVELTE_HOT,
          cause: ProblemCause.TRANSIENT,
          title: "Build error",
          detail: failures.join("\n"),
          file: failures[0]?.split(":")[0]
        };
        standing?.hide();
        sink.raise(problem);
        standing = {
          problem,
          hide: sink.show(problem)
        };
        return undefined;
      }

      if (standing !== undefined) {
        standing.hide();
        sink.recover(standing.problem);
        standing = undefined;
      }

      return applied === undefined ? undefined : sink.applied(applied);
    }
  };
}
