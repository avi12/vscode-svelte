/** The keys of the messages between a page and the host's web bridge; no other bridge of the framework reads them. */
export const REQUEST_KEY = "vscodeSvelteWebRequest";
export const RESPONSE_KEY = "vscodeSvelteWebResponse";
export const EVENT_KEY = "vscodeSvelteWebEvent";

/** Every call a page can make. */
export const WebMethod = {
  STORAGE_GET: "chrome.storage.local.get",
  STORAGE_SET: "chrome.storage.local.set",
  STORAGE_REMOVE: "chrome.storage.local.remove",
  DOWNLOAD: "chrome.downloads.download",
  NOTIFY: "Notification",
  OPEN_FILES: "showOpenFilePicker",
  SAVE_FILE: "showSaveFilePicker",
  WRITE_FILE: "FileSystemWritableFileStream.close",
  OPEN: "open"
} as const;

/** One of `WebMethod`'s values. */
export type WebMethod = (typeof WebMethod)[keyof typeof WebMethod];

export const WebEvent = {
  STORAGE_CHANGED: "chrome.storage.onChanged",
  DOWNLOAD_CHANGED: "chrome.downloads.onChanged",
  NOTIFICATION: "Notification"
} as const;
