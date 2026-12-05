// `chrome.runtime.sendMessage` between the extension's entrypoints, as between a Chrome extension's contexts
import { ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";

import type { MessageSender } from "./types.ts";

const NO_RECEIVER = "Could not establish connection. Receiving end does not exist.";
const PORT_CLOSED = "A listener returned true but its context ended before it called sendResponse.";

/** What an `onMessage` listener is called with. */
type MessageListenerArgs = [message: unknown, sender: MessageSender, sendResponse: (response?: unknown) => void];

/** One instance's `onMessage`, as the others reach it. */
export interface MessageReceiver {
  hasListeners(): boolean;
  collect(request: { message: unknown; sender: MessageSender; respond: (response: Promise<unknown>) => void }): void;
}

function copy(value: unknown) {
  const text: string | undefined = JSON.stringify(value);
  const parsed: unknown = text === undefined ? undefined : JSON.parse(text);
  return parsed;
}

/** A listener answers with `sendResponse` (returning `true` when later) or by returning a promise. */
class MessageEvent extends ChromeEvent<MessageListenerArgs> {
  private readonly closed = Promise.withResolvers<never>();

  constructor(disposal: Disposal) {
    super({ disposal });
    this.closed.promise.catch(() => undefined);
    disposal.add(() => this.closed.reject(new Error(PORT_CLOSED)));
  }

  collect({ message, sender, respond }: Parameters<MessageReceiver["collect"]>[0]) {
    for (const listener of this.listeners) {
      const answer = Promise.withResolvers<unknown>();
      let isAnswered = false;
      function sendResponse(response?: unknown) {
        isAnswered = true;
        answer.resolve(response);
      }

      const returned: unknown = listener(copy(message), sender, sendResponse);
      if (returned instanceof Promise) {
        respond(returned);
      } else if (isAnswered || returned === true) {
        respond(Promise.race([answer.promise, this.closed.promise]));
      }
    }
  }
}

/** `sendMessage` and `onMessage` for one generation. */
export function createMessaging({
  disposal,
  receivers,
  id
}: {
  disposal: Disposal;
  receivers: Set<MessageReceiver>;
  id: string;
}) {
  const onMessage = new MessageEvent(disposal);
  const own: MessageReceiver = {
    hasListeners: () => onMessage.hasListeners(),
    collect: request => onMessage.collect(request)
  };
  receivers.add(own);
  disposal.add(() => receivers.delete(own));

  return {
    onMessage,
    /** The first answer wins; a message never reaches the sender's own listeners. */
    async sendMessage(message: unknown) {
      const others = [...receivers].filter(receiver => receiver !== own && receiver.hasListeners());
      if (others.length === 0) {
        throw new Error(NO_RECEIVER);
      }

      const responses: Promise<unknown>[] = [];
      for (const receiver of others) {
        receiver.collect({
          message,
          sender: {
            id
          },
          respond: response => responses.push(response)
        });
      }
      return responses.length === 0 ? undefined : copy(await Promise.race(responses));
    }
  };
}
