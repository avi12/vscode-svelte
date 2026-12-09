// What a page and the host say to each other for `chrome.*`; no other bridge of the framework reads these keys
import * as z from "zod/mini";

export const REQUEST_KEY = "vscodeSvelteChromeRequest";
export const RESPONSE_KEY = "vscodeSvelteChromeResponse";
export const EVENT_KEY = "vscodeSvelteChromeEvent";
/** What the host calls on the page: the page answers with a response under the same id. */
export const CALL_KEY = "vscodeSvelteChromeCall";

/** Every call a page can make, by the Chrome name. */
export const ChromeMethod = {
  STORAGE_GET: "chrome.storage.get",
  STORAGE_SET: "chrome.storage.set",
  STORAGE_REMOVE: "chrome.storage.remove",
  STORAGE_CLEAR: "chrome.storage.clear",
  RUNTIME_SEND_MESSAGE: "chrome.runtime.sendMessage",
  ALARMS_CREATE: "chrome.alarms.create",
  ALARMS_GET: "chrome.alarms.get",
  ALARMS_GET_ALL: "chrome.alarms.getAll",
  ALARMS_CLEAR: "chrome.alarms.clear",
  ALARMS_CLEAR_ALL: "chrome.alarms.clearAll",
  COMMANDS_GET_ALL: "chrome.commands.getAll"
} as const;

/** One of `ChromeMethod`'s values. */
export type ChromeMethod = (typeof ChromeMethod)[keyof typeof ChromeMethod];

/** What the host pushes to a page. */
export const ChromeEventName = {
  STORAGE_CHANGED: "chrome.storage.onChanged",
  ALARM: "chrome.alarms.onAlarm"
} as const;

/** One of `ChromeEventName`'s values. */
export type ChromeEventName = (typeof ChromeEventName)[keyof typeof ChromeEventName];

/** The areas a page reaches; `session` and `managed` have no honest page counterpart here. */
export const PageStorageArea = {
  LOCAL: "local",
  SYNC: "sync"
} as const;

/** One of `PageStorageArea`'s values. */
export type PageStorageArea = (typeof PageStorageArea)[keyof typeof PageStorageArea];

export const areaName = z.enum(PageStorageArea);

export const requestMessage = z.object({
  [REQUEST_KEY]: z.object({
    id: z.string(),
    method: z.enum(ChromeMethod),
    args: z.optional(z.unknown())
  })
});

export const responseMessage = z.object({
  [RESPONSE_KEY]: z.object({
    id: z.string(),
    result: z.optional(z.unknown()),
    error: z.optional(
      z.object({
        name: z.string(),
        message: z.string()
      })
    )
  })
});

export const eventMessage = z.object({
  [EVENT_KEY]: z.object({
    type: z.enum(ChromeEventName),
    detail: z.unknown()
  })
});

export const callMessage = z.object({
  [CALL_KEY]: z.object({
    id: z.string(),
    message: z.unknown()
  })
});

/** What a page may do; everything left out is refused. */
export interface ChromeAllowance {
  /** The `chrome.storage` keys the page may read, write and watch, in `local` and `sync`. Name no key that holds a secret. */
  storageKeys?: readonly string[];
  /** `chrome.alarms`: the page creates, reads and clears the extension's alarms and hears them fire. */
  alarms?: boolean;
}

/** The change record of one storage key. */
export const storageChange = z.object({
  oldValue: z.optional(z.unknown()),
  newValue: z.optional(z.unknown())
});

export const storageEvent = z.object({
  changes: z.record(z.string(), storageChange),
  areaName
});

export const alarm = z.object({
  name: z.string(),
  scheduledTime: z.number(),
  periodInMinutes: z.optional(z.number())
});

export const alarmInfo = z.object({
  when: z.optional(z.number()),
  delayInMinutes: z.optional(z.number()),
  periodInMinutes: z.optional(z.number())
});
