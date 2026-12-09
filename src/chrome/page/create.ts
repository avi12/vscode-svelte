// A page's `chrome.*` over the link to the host that runs `serveChromePage`
import * as z from "zod/mini";

import { createChromeI18n } from "#chrome/shared/i18n.ts";
import type { ChromeI18nOptions } from "#chrome/shared/i18n.ts";
import {
  alarm,
  CALL_KEY,
  callMessage,
  ChromeEventName,
  ChromeMethod,
  EVENT_KEY,
  eventMessage,
  PageStorageArea,
  REQUEST_KEY,
  RESPONSE_KEY,
  responseMessage,
  storageEvent
} from "#chrome/shared/protocol.ts";
import type { alarmInfo, PageStorageArea as StorageAreaName } from "#chrome/shared/protocol.ts";
import { ChromeEvent } from "#web/core/event.ts";
import type { PageLink } from "#web/page/client.ts";

/** What a page tells of itself at the start; a page cannot ask synchronously. */
export interface PageChromeOptions {
  /** `chrome.runtime.id`. */
  id: string;
  /** Where the extension's files are served to the page (`webview.asWebviewUri(extensionUri)`); `getURL` joins to it. */
  extensionUrl: string;
  /** The catalogs behind `chrome.i18n.getMessage`. */
  i18n?: ChromeI18nOptions;
}

type StorageChanges = Record<
  string,
  {
    oldValue?: unknown;
    newValue?: unknown;
  }
>;
type MessageListenerArgs = [message: unknown, sender: { id: string }, sendResponse: (response?: unknown) => void];

const storageItems = z.record(z.string(), z.unknown());
const alarmOrNothing = z.optional(alarm);
const alarmList = z.array(alarm);
const commandList = z.array(
  z.object({
    name: z.string(),
    description: z.string(),
    shortcut: z.string()
  })
);

/** `onMessage`: its listeners answer by `sendResponse`, `true` for later, or a promise. */
class PageMessageEvent extends ChromeEvent<MessageListenerArgs> {
  constructor(disposal: Set<() => void>) {
    super({ disposal });
  }

  collect({ message, sender }: { message: unknown; sender: { id: string } }) {
    const answers: Promise<unknown>[] = [];
    for (const listener of this.listeners) {
      const answer = Promise.withResolvers<unknown>();
      let isAnswered = false;
      const returned: unknown = listener(message, sender, response => {
        isAnswered = true;
        answer.resolve(response);
      });
      if (returned instanceof Promise) {
        answers.push(returned);
      } else if (isAnswered || returned === true) {
        answers.push(answer.promise);
      }
    }

    return answers;
  }
}

/** The page's `chrome.*` over `link`; `dispose` ends its listeners and its waiting calls. */
export function createPageChrome({ link, options }: { link: PageLink; options: PageChromeOptions }) {
  const pending = new Map<string, PromiseWithResolvers<unknown>>();
  const disposal = new Set<() => void>();
  /** Distinct from the ids of this page before a reload. */
  const session = crypto.randomUUID();
  let calls = 0;

  function call({ method, args }: { method: ChromeMethod; args?: unknown }) {
    const id = `${session}.${calls++}`;
    const answer = Promise.withResolvers<unknown>();
    pending.set(id, answer);
    link.post({
      [REQUEST_KEY]: {
        id,
        method,
        args
      }
    });
    return answer.promise;
  }

  const storageChanged = new ChromeEvent<[changes: StorageChanges, areaName: StorageAreaName]>({ disposal });
  const alarmFired = new ChromeEvent<[fired: z.infer<typeof alarm>]>({ disposal });
  const onMessage = new PageMessageEvent(disposal);
  const areaEvents = {
    [PageStorageArea.LOCAL]: new ChromeEvent<[changes: StorageChanges]>({ disposal }),
    [PageStorageArea.SYNC]: new ChromeEvent<[changes: StorageChanges]>({ disposal })
  };

  function answerCall({ id, message }: { id: string; message: unknown }) {
    const answers = onMessage.collect({
      message,
      sender: {
        id: options.id
      }
    });
    const first = answers.length === 0 ? Promise.reject(new Error("No listener answered.")) : Promise.race(answers);
    void first.then(
      result =>
        link.post({
          [RESPONSE_KEY]: {
            id,
            result
          }
        }),
      (error: unknown) =>
        link.post({
          [RESPONSE_KEY]: {
            id,
            error: {
              name: "Error",
              message: error instanceof Error ? error.message : String(error)
            }
          }
        })
    );
  }

  link.onMessage(message => {
    const answer = responseMessage.safeParse(message).data?.[RESPONSE_KEY];
    if (answer !== undefined) {
      const waiting = pending.get(answer.id);
      pending.delete(answer.id);

      if (answer.error === undefined) {
        waiting?.resolve(answer.result);
      } else {
        const error = new Error(answer.error.message);
        error.name = answer.error.name;
        waiting?.reject(error);
      }

      return;
    }

    const incoming = callMessage.safeParse(message).data?.[CALL_KEY];
    if (incoming !== undefined) {
      answerCall(incoming);
      return;
    }

    const event = eventMessage.safeParse(message).data?.[EVENT_KEY];
    if (event?.type === ChromeEventName.STORAGE_CHANGED) {
      const parsed = storageEvent.safeParse(event.detail).data;
      if (parsed !== undefined) {
        storageChanged.dispatch(parsed.changes, parsed.areaName);
        areaEvents[parsed.areaName].dispatch(parsed.changes);
      }
    } else if (event?.type === ChromeEventName.ALARM) {
      const fired = alarm.safeParse(event.detail).data;
      if (fired !== undefined) {
        alarmFired.dispatch(fired);
      }
    }
  });

  function storageArea(area: StorageAreaName) {
    return {
      async get(keys?: string | string[] | Record<string, unknown> | null) {
        return storageItems.parse(
          await call({
            method: ChromeMethod.STORAGE_GET,
            args: {
              area,
              payload: keys
            }
          })
        );
      },
      async set(items: Record<string, unknown>) {
        await call({
          method: ChromeMethod.STORAGE_SET,
          args: {
            area,
            payload: items
          }
        });
      },
      async remove(keys: string | string[]) {
        await call({
          method: ChromeMethod.STORAGE_REMOVE,
          args: {
            area,
            payload: keys
          }
        });
      },
      async clear() {
        await call({
          method: ChromeMethod.STORAGE_CLEAR,
          args: {
            area
          }
        });
      },
      onChanged: areaEvents[area]
    };
  }

  const i18n = createChromeI18n(options.i18n);
  const chrome = {
    storage: {
      local: storageArea(PageStorageArea.LOCAL),
      sync: storageArea(PageStorageArea.SYNC),
      onChanged: storageChanged
    },
    runtime: {
      id: options.id,
      getURL: (path: string) => new URL(path.replace(/^\//u, ""), options.extensionUrl.replace(/\/?$/u, "/")).href,
      /** To the extension host's `onMessage` listeners; resolves with the first answer. */
      sendMessage: (message: unknown) =>
        call({
          method: ChromeMethod.RUNTIME_SEND_MESSAGE,
          args: message
        }),
      onMessage
    },
    alarms: {
      async create(...args: [info: z.infer<typeof alarmInfo>] | [name: string, info: z.infer<typeof alarmInfo>]) {
        await call({
          method: ChromeMethod.ALARMS_CREATE,
          args
        });
      },
      async get(name?: string) {
        return alarmOrNothing.parse(
          await call({
            method: ChromeMethod.ALARMS_GET,
            args: name
          })
        );
      },
      async getAll() {
        return alarmList.parse(await call({ method: ChromeMethod.ALARMS_GET_ALL }));
      },
      async clear(name?: string) {
        return z.boolean().parse(
          await call({
            method: ChromeMethod.ALARMS_CLEAR,
            args: name
          })
        );
      },
      async clearAll() {
        return z.boolean().parse(await call({ method: ChromeMethod.ALARMS_CLEAR_ALL }));
      },
      onAlarm: alarmFired
    },
    commands: {
      async getAll() {
        return commandList.parse(await call({ method: ChromeMethod.COMMANDS_GET_ALL }));
      }
    },
    i18n
  };

  return {
    chrome,
    dispose() {
      for (const dispose of disposal) {
        dispose();
      }
      disposal.clear();
      for (const waiting of pending.values()) {
        waiting.reject(new Error("The page's chrome was disposed."));
      }
      pending.clear();
    }
  };
}
