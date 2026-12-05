// The events a page can subscribe to, shaped as VS Code's `Event`s
import type * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { startSubscription } from "#webview/window/client.ts";
import type { WindowSubscription } from "#webview/window/schema/workspace.ts";

/** A subscription of a page. It outlives host swaps; changes made during one are not delivered. */
export interface Subscription {
  /** Resolves once the host listens; rejects when it refuses. */
  ready: Promise<void>;
  /** Stops listening. */
  dispose(): void;
}

/** Subscribes, passing `listener` each value that passes `schema`: what the host sends is checked here too. */
export function subscribe<Schema extends z.ZodMiniType>({
  subscription,
  schema,
  listener
}: {
  subscription: WindowSubscription;
  schema: Schema;
  listener: (value: z.infer<Schema>) => void;
}) {
  const isValue = createGuard(schema);
  let resolve: (() => void) | undefined;
  let reject: ((error: Error) => void) | undefined;
  const ready = new Promise<void>((onReady, onRefusal) => {
    resolve = onReady;
    reject = onRefusal;
  });
  // Handled here, so a page that never awaits `ready` gets no unhandled rejection
  ready.catch(() => undefined);
  const { dispose } = startSubscription({
    subscription,
    receive(value) {
      if (isValue(value)) {
        listener(value);
      } else {
        console.warn(`The host sent ${subscription.event} an unexpected value`);
      }
    },
    started: () => resolve?.(),
    refused(error) {
      // Logged as well: after a swap `ready` has settled already
      console.warn(error);
      reject?.(error);
    }
  });
  return {
    ready,
    dispose
  } satisfies Subscription;
}
