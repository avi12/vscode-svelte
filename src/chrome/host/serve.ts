// The host's end of `chrome.*` for a page: what the page may call, answered from the host's own `chrome`
import * as z from "zod/mini";

import {
  alarmInfo,
  areaName,
  CALL_KEY,
  ChromeEventName,
  ChromeMethod,
  EVENT_KEY,
  REQUEST_KEY,
  requestMessage,
  RESPONSE_KEY,
  responseMessage
} from "#chrome/shared/protocol.ts";
import type { alarm, ChromeAllowance } from "#chrome/shared/protocol.ts";
import { createGuard } from "#lib/zod-guard.ts";
import type { BridgedWebview } from "#web/page/bridge.ts";

import type { HostChrome } from "./on.ts";

/** What serving a page uses of `chrome`. */
type ServedChrome = Pick<HostChrome, "storage" | "runtime" | "alarms" | "commands">;

const keyList = z.array(z.string());
const keysOrDefaults = z.nullish(z.union([z.string(), keyList, z.record(z.string(), z.unknown())]));
const storageCall = z.object({
  area: areaName,
  payload: z.optional(z.unknown())
});
const items = z.record(z.string(), z.unknown());
const isString = createGuard(z.string());
const isKeyList = createGuard(keyList);

/** `alarmInfo` without its absent fields, as `exactOptionalPropertyTypes` wants. */
function createInfo({ when, delayInMinutes, periodInMinutes }: z.infer<typeof alarmInfo> = {}) {
  return {
    ...(when !== undefined && {
      when
    }),
    ...(delayInMinutes !== undefined && {
      delayInMinutes
    }),
    ...(periodInMinutes !== undefined && {
      periodInMinutes
    })
  };
}

function refuse(what: string): never {
  throw new Error(`The extension does not let this page ${what}.`);
}

/** Lets the page of `webview` call what `allow` names of `chrome`; ends with the returned `dispose`. */
export function serveChromePage({
  chrome,
  webview,
  allow
}: {
  chrome: ServedChrome;
  webview: BridgedWebview;
  allow: ChromeAllowance;
}) {
  const allowedKeys = new Set(allow.storageKeys);
  const pendingCalls = new Map<string, PromiseWithResolvers<unknown>>();
  let calls = 0;

  function checkedKeys(keys: readonly string[]) {
    const denied = keys.find(key => !allowedKeys.has(key));
    return denied === undefined ? [...keys] : refuse(`use the storage key "${denied}"`);
  }

  function keysOf(value: z.infer<typeof keysOrDefaults>) {
    if (value === null || value === undefined) {
      return [...allowedKeys];
    }

    if (isString(value)) {
      return [value];
    }

    return isKeyList(value) ? value : Object.keys(value);
  }

  function requireAlarms() {
    if (!allow.alarms) {
      refuse("use alarms");
    }

    return chrome.alarms;
  }

  const handlers: Record<ChromeMethod, (args: unknown) => Promise<unknown>> = {
    async [ChromeMethod.STORAGE_GET](args) {
      const { area, payload } = storageCall.parse(args);
      const keys = keysOrDefaults.parse(payload);
      checkedKeys(keysOf(keys));
      // `null` asks for everything, which is the allowed keys
      return chrome.storage[area].get(keys ?? [...allowedKeys]);
    },
    async [ChromeMethod.STORAGE_SET](args) {
      const { area, payload } = storageCall.parse(args);
      const given = items.parse(payload);
      checkedKeys(Object.keys(given));
      await chrome.storage[area].set(given);
    },
    async [ChromeMethod.STORAGE_REMOVE](args) {
      const { area, payload } = storageCall.parse(args);
      const keys = z.union([z.string(), keyList]).parse(payload);
      await chrome.storage[area].remove(checkedKeys([keys].flat()));
    },
    // Only what the page may touch: the host's other keys are not its to clear
    async [ChromeMethod.STORAGE_CLEAR](args) {
      const { area } = storageCall.parse(args);
      await chrome.storage[area].remove([...allowedKeys]);
    },
    async [ChromeMethod.RUNTIME_SEND_MESSAGE](message) {
      const responses: Promise<unknown>[] = [];
      chrome.runtime.onMessage.collect({
        message,
        sender: {
          id: chrome.runtime.id
        },
        respond: response => responses.push(response)
      });

      if (responses.length === 0) {
        throw new Error("Could not establish connection. Receiving end does not exist.");
      }

      return Promise.race(responses);
    },
    async [ChromeMethod.ALARMS_CREATE](args) {
      const [first, second] = z.tuple([z.union([z.string(), alarmInfo]), z.optional(alarmInfo)]).parse(args);
      const alarms = requireAlarms();
      await (isString(first) ? alarms.create(first, createInfo(second)) : alarms.create(createInfo(first)));
    },
    async [ChromeMethod.ALARMS_GET](name) {
      return requireAlarms().get(z.optional(z.string()).parse(name));
    },
    async [ChromeMethod.ALARMS_GET_ALL]() {
      return requireAlarms().getAll();
    },
    async [ChromeMethod.ALARMS_CLEAR](name) {
      return requireAlarms().clear(z.optional(z.string()).parse(name));
    },
    async [ChromeMethod.ALARMS_CLEAR_ALL]() {
      return requireAlarms().clearAll();
    },
    async [ChromeMethod.COMMANDS_GET_ALL]() {
      return chrome.commands.getAll();
    }
  };

  function reply({
    id,
    ...outcome
  }: {
    id: string;
    result?: unknown;
    error?: {
      name: string;
      message: string;
    };
  }) {
    void webview.postMessage({
      [RESPONSE_KEY]: {
        id,
        ...outcome
      }
    });
  }

  const subscription = webview.onDidReceiveMessage(message => {
    const answer = responseMessage.safeParse(message).data?.[RESPONSE_KEY];
    if (answer !== undefined) {
      const pending = pendingCalls.get(answer.id);
      pendingCalls.delete(answer.id);

      if (answer.error === undefined) {
        pending?.resolve(answer.result);
      } else {
        pending?.reject(new Error(answer.error.message));
      }

      return;
    }

    const parsed = requestMessage.safeParse(message).data?.[REQUEST_KEY];
    if (parsed === undefined) {
      return;
    }

    const { id, method, args } = parsed;
    void handlers[method](args).then(
      result =>
        reply({
          id,
          result
        }),
      (error: unknown) =>
        reply({
          id,
          error: {
            name: error instanceof Error ? error.name : "Error",
            message: error instanceof Error ? error.message : String(error)
          }
        })
    );
  });

  function emit({ type, detail }: { type: ChromeEventName; detail: unknown }) {
    void webview.postMessage({
      [EVENT_KEY]: {
        type,
        detail
      }
    });
  }

  interface Change {
    oldValue?: unknown;
    newValue?: unknown;
  }
  type Changes = Record<string, Change>;

  function relayStorage({ changes, name }: { changes: Changes; name: string }) {
    const area = areaName.safeParse(name).data;
    const visible = Object.entries(changes).filter(([key]) => allowedKeys.has(key));
    const isVisible = area !== undefined && visible.length > 0;
    if (isVisible) {
      emit({
        type: ChromeEventName.STORAGE_CHANGED,
        detail: {
          changes: Object.fromEntries(visible),
          areaName: area
        }
      });
    }
  }

  function relayAlarm(fired: z.infer<typeof alarm>) {
    emit({
      type: ChromeEventName.ALARM,
      detail: fired
    });
  }

  // Chrome calls an event's listeners with positional arguments
  function onStorageChanged(...[changes, name]: [Changes, string]) {
    relayStorage({
      changes,
      name
    });
  }

  chrome.storage.onChanged.addListener(onStorageChanged);

  if (allow.alarms) {
    chrome.alarms.onAlarm.addListener(relayAlarm);
  }

  return {
    /** The extension host's `chrome.runtime.sendMessage` to this page: its `onMessage` listeners answer. */
    async sendMessage(message: unknown) {
      const id = `host.${calls++}`;
      const answer = Promise.withResolvers<unknown>();
      pendingCalls.set(id, answer);
      void webview.postMessage({
        [CALL_KEY]: {
          id,
          message
        }
      });
      return answer.promise;
    },
    dispose() {
      subscription.dispose();
      chrome.storage.onChanged.removeListener(onStorageChanged);
      chrome.alarms.onAlarm.removeListener(relayAlarm);
      for (const pending of pendingCalls.values()) {
        pending.reject(new Error("The page went away before it answered."));
      }
      pendingCalls.clear();
    }
  };
}
