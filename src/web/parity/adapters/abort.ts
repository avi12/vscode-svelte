// `AbortSignal` and `CancellationToken`, each from the other
import { toDisposable } from "./dispose.ts";
import type { Disposable } from "./dispose.ts";

/** VS Code's `CancellationToken`. */
export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(
    listener: (event: unknown) => unknown,
    thisArgs?: unknown,
    disposables?: Disposable[]
  ): Disposable;
}

/** An `AbortSignal` that aborts when `token` is cancelled, at once if it already is. */
export function signalOfToken(token: CancellationToken) {
  const controller = new AbortController();
  if (token.isCancellationRequested) {
    controller.abort();
    return controller.signal;
  }

  const subscription = token.onCancellationRequested(() => {
    subscription.dispose();
    controller.abort();
  });
  return controller.signal;
}

/**
 * A `CancellationToken` that is cancelled when `signal` aborts. As in VS Code, a listener added after cancellation is
 * called asynchronously, and each listener is called once, with `undefined`.
 */
export function tokenOfSignal(signal: AbortSignal) {
  return {
    get isCancellationRequested() {
      return signal.aborted;
    },
    onCancellationRequested(listener: (event: unknown) => unknown, thisArgs?: unknown, disposables?: Disposable[]) {
      let isActive = true;
      function run() {
        if (isActive) {
          isActive = false;
          listener.call(thisArgs, undefined);
        }
      }

      const timer = signal.aborted ? setTimeout(run, 0) : undefined;

      function stop() {
        isActive = false;
        signal.removeEventListener("abort", run);
        clearTimeout(timer);
      }

      if (!signal.aborted) {
        signal.addEventListener("abort", run, { once: true });
      }

      const disposable = toDisposable(stop);
      disposables?.push(disposable);
      return disposable;
    }
  } satisfies CancellationToken;
}

/** A `CancellationTokenSource` over an `AbortController`. */
export function createTokenSource() {
  const controller = new AbortController();
  return {
    token: tokenOfSignal(controller.signal),
    signal: controller.signal,
    cancel() {
      controller.abort();
    },
    dispose() {
      // Disposing a source does not cancel it; listeners of a token nobody can cancel any more are dropped by the GC
    }
  };
}
