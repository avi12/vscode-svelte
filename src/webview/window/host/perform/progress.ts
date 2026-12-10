// A progress VS Code shows for as long as the page's task runs
import { window } from "vscode";
import type { CancellationToken, CancellationTokenSource, Progress } from "vscode";

import { plainText, withoutUndefined } from "#webview/window/host/values.ts";
import type { WindowCall } from "#webview/window/protocol.ts";
import type { WINDOW_METHOD } from "#webview/window/schema/names.ts";

/** A progress report as VS Code takes it. */
interface ProgressValue {
  message?: string;
  increment?: number;
}

/** A call that still runs. */
export interface Running {
  cancellation: CancellationTokenSource;
  /** Set while a progress shows. */
  progress?: Progress<ProgressValue>;
  /** Ends a shown progress. */
  end?: () => void;
}

/** What a shown progress tells its page, and whether its call still runs. */
export interface ShownProgress {
  options: Extract<WindowCall, { method: typeof WINDOW_METHOD.WITH_PROGRESS }>["args"]["options"];
  call: Running;
  isRunning(): boolean;
  onStarted(): void;
  onCancelled(): void;
}

/** Resolves once the page ends the progress. */
export function showProgress({ options, call, isRunning, onStarted, onCancelled }: ShownProgress) {
  const { title, ...rest } = options;
  return window.withProgress(
    {
      ...withoutUndefined(rest),
      ...(title === undefined ? {} : { title: plainText(title) })
    },
    (progress: Progress<ProgressValue>, token: CancellationToken) =>
      new Promise<void>(resolve => {
        // Aborted before VS Code started it
        if (!isRunning()) {
          resolve();
          return;
        }

        call.progress = progress;
        call.end = resolve;
        token.onCancellationRequested(onCancelled);
        onStarted();
      })
  );
}
