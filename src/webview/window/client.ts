// The page's end of the window bridge: posts calls and subscriptions, and settles each with the host's answers
import { linkToHost } from "#webview/page.ts";

import { HOST_KIND, isHostEnvelope, PAGE_KIND, WINDOW_MESSAGE } from "./protocol.ts";
import type { WindowCall, WindowHostMessage, WindowPageMessage } from "./protocol.ts";
import type { WindowSubscription } from "./schema/workspace.ts";

/** What a progress call hears besides its result. */
export interface ProgressListeners {
  onStarted(): void;
  onCancelled(): void;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  progress: ProgressListeners | undefined;
}

/** A subscription that lasts until the page disposes it, across host swaps. */
interface Subscribed {
  subscription: WindowSubscription;
  receive(value: unknown): void;
  started(): void;
  refused(error: Error): void;
}

type Envelope<Message> = Record<typeof WINDOW_MESSAGE, Message>;

type Sent =
  | {
      kind: typeof PAGE_KIND.CALL;
      call: WindowCall;
    }
  | {
      kind: typeof PAGE_KIND.PROGRESS_REPORT;
      message?: string;
      increment?: number;
    }
  | { kind: typeof PAGE_KIND.PROGRESS_END | typeof PAGE_KIND.UNSUBSCRIBE | typeof PAGE_KIND.CHECK }
  | {
      kind: typeof PAGE_KIND.SUBSCRIBE;
      subscription: WindowSubscription;
    };

const pending = new Map<number, Pending>();
const subscribed = new Map<number, Subscribed>();
let connection:
  | {
      session: string;
      post: (message: Envelope<WindowPageMessage>) => void;
    }
  | undefined;
let lastId = 0;

/** Listens from the first call on, so a page that makes none costs nothing. */
function connect() {
  if (connection !== undefined) {
    return connection;
  }

  const link = linkToHost<Envelope<WindowPageMessage>, Envelope<WindowHostMessage>>(isHostEnvelope);
  link.onMessage(envelope => settle(envelope[WINDOW_MESSAGE]));
  connection = {
    session: crypto.randomUUID(),
    post: link.post
  };
  // The next host knows nothing of this page's subscriptions, and may have missed a call sent while none listened.
  // Messages arrive in order, so an answer already on its way settles its call before the check's failure does
  link.onHostSwap(() => {
    for (const id of pending.keys()) {
      send({
        kind: PAGE_KIND.CHECK,
        id
      });
    }
    for (const [id, { subscription }] of subscribed) {
      send({
        id,
        kind: PAGE_KIND.SUBSCRIBE,
        subscription
      });
    }
  });
  return connection;
}

function send(message: Sent & { id: number }) {
  const { session, post } = connect();
  post({
    [WINDOW_MESSAGE]: {
      ...message,
      session
    }
  });
}

function hear({ subscriber, message }: { subscriber: Subscribed; message: WindowHostMessage }) {
  switch (message.kind) {
    case HOST_KIND.SUBSCRIBED:
      subscriber.started();
      return;
    case HOST_KIND.EVENT:
      subscriber.receive(message.value ?? undefined);
      return;
    case HOST_KIND.FAILURE:
      subscribed.delete(message.id);
      subscriber.refused(new Error(message.error));
      return;
  }
}

function settle(message: WindowHostMessage) {
  // An answer to an earlier load of this page carries that load's session
  if (message.session !== connection?.session) {
    return;
  }

  const subscriber = subscribed.get(message.id);
  if (subscriber !== undefined) {
    hear({
      subscriber,
      message
    });
    return;
  }

  const call = pending.get(message.id);
  if (call === undefined) {
    return;
  }

  switch (message.kind) {
    case HOST_KIND.PROGRESS_STARTED:
      call.progress?.onStarted();
      return;
    case HOST_KIND.PROGRESS_CANCELLED:
      call.progress?.onCancelled();
      return;
    case HOST_KIND.RESULT:
      pending.delete(message.id);
      // VS Code sends messages as JSON, which may turn a missing choice into `null`
      call.resolve(message.value ?? undefined);
      return;
    case HOST_KIND.FAILURE:
      pending.delete(message.id);
      call.reject(new Error(message.error));
      return;
  }
}

/** Sends `call` to the host; `answer` rejects when the host refuses, fails or is swapped before answering. */
export function startCall({ call, progress }: { call: WindowCall; progress?: ProgressListeners }) {
  const id = ++lastId;

  const answer = new Promise<unknown>((resolve, reject) => {
    pending.set(id, {
      resolve,
      reject,
      progress
    });
    send({
      id,
      kind: PAGE_KIND.CALL,
      call
    });
  });
  return {
    answer,
    report(value: { message?: string; increment?: number }) {
      send({
        ...value,
        id,
        kind: PAGE_KIND.PROGRESS_REPORT
      });
    },
    end() {
      send({
        kind: PAGE_KIND.PROGRESS_END,
        id
      });
    }
  };
}

/** Sends `call` and resolves with the answer once it passes `isAnswer`. */
export async function requestHost<Answer>({
  call,
  isAnswer
}: {
  call: WindowCall;
  isAnswer: (value: unknown) => value is Answer;
}) {
  const value = await startCall({ call }).answer;
  if (!isAnswer(value)) {
    throw new Error(`The host answered ${call.method} with an unexpected value`);
  }

  return value;
}

/** Subscribes until the returned `dispose`; `receive` hears each event's value, unchecked. */
export function startSubscription(subscriber: Subscribed) {
  const id = ++lastId;
  subscribed.set(id, subscriber);
  send({
    id,
    kind: PAGE_KIND.SUBSCRIBE,
    subscription: subscriber.subscription
  });
  return {
    dispose() {
      if (subscribed.delete(id)) {
        send({
          kind: PAGE_KIND.UNSUBSCRIBE,
          id
        });
        subscriber.started();
      }
    }
  };
}
