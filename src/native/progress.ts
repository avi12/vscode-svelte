// Progress in the notification area, the status bar or a view, reporting a percentage rather than increments
import { ProgressLocation, window } from "vscode";
import type { CancellationToken } from "vscode";

/** Where the progress shows. */
export const Place = {
  NOTIFICATION: "notification",
  WINDOW: "window",
  SOURCE_CONTROL: "source-control"
} as const;

const LOCATIONS = {
  [Place.NOTIFICATION]: ProgressLocation.Notification,
  [Place.WINDOW]: ProgressLocation.Window,
  [Place.SOURCE_CONTROL]: ProgressLocation.SourceControl
} as const;

const PERCENT = 100;

/** What {@link runWithProgress} works on. */
export interface ProgressTask<Result> {
  title: string;
  /** One of {@link Place}, or the id of a view. */
  place: (typeof Place)[keyof typeof Place] | { viewId: string };
  /** Shows a cancel button; the task reads the token. */
  isCancellable?: boolean;
  /** What runs while the progress shows; `report` moves it, and `token` is cancelled by the cancel button. */
  task(report: (value: ProgressReport) => void, token: CancellationToken): PromiseLike<Result>;
}

/** What a task reports. */
export interface ProgressReport {
  /** How far it is, 0 to 100; VS Code is told the part that came after what was reported before. */
  percent?: number;
  message?: string;
}

/** Runs `task` while VS Code shows its progress; resolves with the task's result. */
export function runWithProgress<Result>({ title, place, isCancellable = false, task }: ProgressTask<Result>) {
  const location = typeof place === "string" ? LOCATIONS[place] : { viewId: place.viewId };
  return window.withProgress(
    {
      location,
      title,
      cancellable: isCancellable
    },
    (progress, token) => {
      let reached = 0;
      return task(({ percent, message }) => {
        const next = percent === undefined ? reached : Math.min(PERCENT, Math.max(reached, percent));
        progress.report({
          ...(message === undefined ? {} : { message }),
          ...(next === reached ? {} : { increment: next - reached })
        });
        reached = next;
      }, token);
    }
  );
}
