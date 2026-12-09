// `Symbol.dispose` on what VS Code disposes, so `using` works
import type { Uninstall } from "#web/parity/install.ts";

/** What undoes itself, as VS Code's `Disposable`. */
export interface Disposable {
  dispose(): unknown;
}

/** `value` with `[Symbol.dispose]` calling its `dispose`; the same object, so identity holds. */
export function withSymbolDispose<Value extends Disposable>(value: Value) {
  return Object.assign(value, {
    [Symbol.dispose]() {
      value.dispose();
    }
  });
}

/** A disposable of one function, as `new Disposable(callOnDispose)`; it runs once. */
export function toDisposable(onDispose: Uninstall) {
  let isDisposed = false;
  return withSymbolDispose({
    dispose() {
      if (isDisposed) {
        return;
      }

      isDisposed = true;
      onDispose();
    }
  });
}
