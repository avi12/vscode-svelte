// `window.withProgress` of `vscode-svelte/window`: the task runs in the page while VS Code shows its progress
import { startCall } from "./client.ts";
import { WINDOW_METHOD } from "./schema/names.ts";
import type { ProgressLocation } from "./schema/names.ts";

/** VS Code's `ProgressOptions`. */
export interface ProgressOptions {
  location: (typeof ProgressLocation)[keyof typeof ProgressLocation] | { viewId: string };
  title?: string;
  cancellable?: boolean;
}

/** What a task reports, as VS Code's `Progress` takes it. */
export interface Progress {
  report(value: { message?: string; increment?: number }): void;
}

/** VS Code's `CancellationToken`, as far as a page needs it. */
export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
}

/** A token with the means to cancel it. */
function createCancellation() {
  const controller = new AbortController();
  const token: CancellationToken = {
    get isCancellationRequested() {
      return controller.signal.aborted;
    },
    onCancellationRequested(listener) {
      const registration = new AbortController();
      controller.signal.addEventListener("abort", () => listener(), { signal: registration.signal });
      return { dispose: () => registration.abort() };
    }
  };
  return {
    token,
    cancel: () => controller.abort()
  };
}

/**
 * Shows a progress while `task` runs and resolves with its result. The task starts once VS Code shows the progress,
 * so a refused call rejects without running it; a host swap midway cancels the token, and the task decides when to end.
 */
export async function withProgress<Result>(
  options: ProgressOptions,
  task: (progress: Progress, token: CancellationToken) => PromiseLike<Result>
) {
  const { token, cancel } = createCancellation();
  // Not `Promise.withResolvers`: a page's own `lib` may predate it
  let start: (() => void) | undefined;
  let fail: ((error: unknown) => void) | undefined;
  const started = new Promise<void>((resolve, reject) => {
    start = resolve;
    fail = reject;
  });
  const call = startCall({
    call: {
      method: WINDOW_METHOD.WITH_PROGRESS,
      args: {
        options
      }
    },
    progress: {
      onStarted: () => start?.(),
      onCancelled: cancel
    }
  });

  /** A failure before the start rejects the whole call; a later one only cancels the task. */
  async function watchAnswer() {
    try {
      await call.answer;
    } catch (error) {
      fail?.(error);
      cancel();
    }
  }

  void watchAnswer();
  await started;
  try {
    return await task({ report: call.report }, token);
  } finally {
    call.end();
  }
}
