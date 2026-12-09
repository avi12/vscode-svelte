import { API_HOST_KIND, API_MESSAGE, API_PAGE_KIND, isApiHostEnvelope } from "#webview/api/protocol.ts";
import type { ApiHostMessage, ApiPageMessage, ApiTarget } from "#webview/api/protocol.ts";
// The page's end of the generic api: posts invokes and listens, and settles each with the host's answers
import { linkToHost } from "#webview/page.ts";

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

/** A listener that lasts until its owner disposes it, across host swaps. */
interface Listening {
  scope: string;
  path: string;
  receive(value: unknown): void;
  started(): void;
  refused(error: Error): void;
}

type Envelope<Message> = Record<typeof API_MESSAGE, Message>;

/** What a page sends, with the id that addresses its answer. */
type Sent = DistributiveOmit<ApiPageMessage, "session"> & { id: number };

type DistributiveOmit<Type, Key extends PropertyKey> = Type extends unknown ? Omit<Type, Key> : never;

const pending = new Map<number, Pending>();
const listening = new Map<number, Listening>();
let connection:
  | {
      session: string;
      post: (message: Envelope<ApiPageMessage>) => void;
    }
  | undefined;
let lastId = 0;

/** Listens from the first call on, so a page that makes none costs nothing. */
function connect() {
  if (connection !== undefined) {
    return connection;
  }

  const link = linkToHost<Envelope<ApiPageMessage>, Envelope<ApiHostMessage>>(isApiHostEnvelope);
  link.onMessage(envelope => settle(envelope[API_MESSAGE]));
  connection = {
    session: crypto.randomUUID(),
    post: link.post
  };
  // The next host knows nothing of this page's listeners or handles, and may have missed a call sent while none listened
  link.onHostSwap(() => {
    for (const id of pending.keys()) {
      send({
        kind: API_PAGE_KIND.CHECK,
        id
      });
    }

    for (const [id, { scope, path }] of listening) {
      send({
        kind: API_PAGE_KIND.LISTEN,
        id,
        scope,
        path
      });
    }
  });
  return connection;
}

function send(message: Sent) {
  const { session, post } = connect();
  post({
    [API_MESSAGE]: {
      ...message,
      session
    }
  });
}

function hear({ listener, message }: { listener: Listening; message: ApiHostMessage }) {
  switch (message.kind) {
    case API_HOST_KIND.SUBSCRIBED:
      listener.started();
      return;
    case API_HOST_KIND.EVENT:
      listener.receive(message.value ?? undefined);
      return;
    case API_HOST_KIND.FAILURE:
      listening.delete(message.id);
      listener.refused(new Error(message.error));
      return;
  }
}

function settle(message: ApiHostMessage) {
  // An answer to an earlier load of this page carries that load's session
  if (message.session !== connection?.session) {
    return;
  }

  const listener = listening.get(message.id);
  if (listener !== undefined) {
    hear({
      listener,
      message
    });
    return;
  }

  const call = pending.get(message.id);
  if (call === undefined) {
    return;
  }

  switch (message.kind) {
    case API_HOST_KIND.RESULT:
      pending.delete(message.id);
      // VS Code sends messages as JSON, which may turn a missing value into `null`
      call.resolve(message.value ?? undefined);
      return;
    case API_HOST_KIND.FAILURE:
      pending.delete(message.id);
      call.reject(new Error(message.error));
      return;
  }
}

/** Sends a call on a member or a handle; resolves with the host's data, unchecked. */
export function invokeApi({ scope, target }: { scope: string; target: ApiTarget }) {
  const id = ++lastId;
  return new Promise<unknown>((resolve, reject) => {
    pending.set(id, {
      resolve,
      reject
    });
    send({
      id,
      kind: API_PAGE_KIND.INVOKE,
      scope,
      target
    });
  });
}

/** Listens to an event until the returned `dispose`; `receive` hears each value, unchecked. */
export function listenApi(listener: Listening) {
  const id = ++lastId;
  listening.set(id, listener);
  send({
    id,
    kind: API_PAGE_KIND.LISTEN,
    scope: listener.scope,
    path: listener.path
  });
  return {
    dispose() {
      if (listening.delete(id)) {
        send({
          kind: API_PAGE_KIND.UNLISTEN,
          id
        });
      }
    }
  };
}

/** Ends one handle, or with none every handle and listener of the scope. */
export function releaseApi({ scope, handle }: { scope: string; handle?: string }) {
  if (handle === undefined) {
    for (const [id, listener] of listening) {
      if (listener.scope === scope) {
        listening.delete(id);
      }
    }
  }

  send({
    id: ++lastId,
    kind: API_PAGE_KIND.RELEASE,
    scope,
    ...(handle === undefined ? {} : { handle })
  });
}
