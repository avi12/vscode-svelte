// A broadcast that outlives hot swaps: plain data, so every version of the code can publish into it and listen to it

/** How many events wait for the next generation's listener. */
const PENDING_LIMIT = 100;

/** Listeners and what waits for one. */
export interface Channel<Args extends unknown[]> {
  listeners: Set<(...args: Args) => void>;
  /** Its last listeners went with their generation: what is published now waits for the next one. */
  isOrphaned: boolean;
  pending: Args[];
}

/** An empty channel; an `isOrphaned` one holds what is published until somebody listens. */
export function createChannel<Args extends unknown[]>(isOrphaned = false) {
  const channel: Channel<Args> = {
    listeners: new Set(),
    isOrphaned,
    pending: []
  };
  return channel;
}

/** Calls the listeners, or holds the event when their generation is ending. */
export function publish<Args extends unknown[]>({ channel, args }: { channel: Channel<Args>; args: NoInfer<Args> }) {
  if (channel.listeners.size === 0) {
    if (channel.isOrphaned && channel.pending.length < PENDING_LIMIT) {
      channel.pending.push(args);
    }

    return;
  }

  for (const listener of Array.from(channel.listeners)) {
    listener(...args);
  }
}

/** Connects `listener`; the returned function takes whether the listener's generation is ending. */
export function subscribe<Args extends unknown[]>({
  channel,
  listener
}: {
  channel: Channel<Args>;
  listener: (...args: Args) => void;
}) {
  channel.listeners.add(listener);
  channel.isOrphaned = false;

  if (channel.pending.length > 0) {
    // After the caller's own `addListener` returns, and after the listeners added beside it
    queueMicrotask(() => {
      for (const args of channel.pending.splice(0)) {
        publish({
          channel,
          args
        });
      }
    });
  }

  return (isDisposal: boolean) => {
    channel.listeners.delete(listener);

    if (isDisposal && channel.listeners.size === 0) {
      channel.isOrphaned = true;
    }
  };
}
