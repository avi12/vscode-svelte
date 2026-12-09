// A VS Code `Event` as an `EventTarget`
import { withSymbolDispose } from "./dispose.ts";
import type { Disposable } from "./dispose.ts";

/** VS Code's `Event<T>`: a function taking a listener and answering what removes it. */
export type VscodeEvent<Value> = (listener: (value: Value) => unknown) => Disposable;

/**
 * The event as an `EventTarget` firing `CustomEvent`s of `type`, with the value as `detail`. Differences from the
 * web: it listens to the event from the start, so `dispose` it when done; events carry no `target` chain.
 */
export function asEventTarget<Value>({ event, type }: { event: VscodeEvent<Value>; type: string }) {
  const target = new EventTarget();
  const subscription = event(detail => {
    target.dispatchEvent(new CustomEvent(type, { detail }));
  });
  return withSymbolDispose(
    Object.assign(target, {
      dispose() {
        subscription.dispose();
      }
    })
  );
}
