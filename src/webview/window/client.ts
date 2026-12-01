// The page's end of the window bridge: posts calls and settles each with the host's answer
import { linkToHost } from "#webview/page.ts";

import { HOST_KIND, isHostEnvelope, PAGE_KIND, WINDOW_MESSAGE } from "./protocol.ts";
import type { WindowCall, WindowHostMessage, WindowPageMessage } from "./protocol.ts";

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
  | { kind: typeof PAGE_KIND.PROGRESS_END };

const pending = new Map<number, Pending>();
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
  return connection;
}

function settle(message: WindowHostMessage) {
  const call = pending.get(message.id);
  // An answer to an earlier load of this page carries that load's session
  const isAwaited = call !== undefined && message.session === connection?.session;
  if (!isAwaited) {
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
  const { session, post } = connect();
  const id = ++lastId;

  function send(message: Sent) {
    post({
      [WINDOW_MESSAGE]: {
        ...message,
        session,
        id
      }
    });
  }

  const answer = new Promise<unknown>((resolve, reject) => {
    pending.set(id, {
      resolve,
      reject,
      progress
    });
    send({
      kind: PAGE_KIND.CALL,
      call
    });
  });
  return {
    answer,
    report(value: { message?: string; increment?: number }) {
      send({
        ...value,
        kind: PAGE_KIND.PROGRESS_REPORT
      });
    },
    end() {
      send({ kind: PAGE_KIND.PROGRESS_END });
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
