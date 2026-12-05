// A page's end of the web bridge: the web APIs a VS Code webview blocks or lacks, under their own names
import * as z from "zod/mini";

import type { StorageChanges } from "#web/chrome/storage/types.ts";
import { ChromeEvent } from "#web/core/event.ts";
import { createWritable } from "#web/standard/file-handles.ts";
import type { FilePickerOptions } from "#web/standard/pickers.ts";

import { EVENT_KEY, REQUEST_KEY, RESPONSE_KEY, WebEvent, WebMethod } from "./protocol.ts";

/** The way to the host. */
export interface PageLink {
  post(message: unknown): void;
  onMessage(listener: (message: unknown) => void): void;
}

const response = z.object({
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
const hostEvent = z.object({
  [EVENT_KEY]: z.object({
    type: z.string(),
    detail: z.unknown()
  })
});
const notificationDetail = z.object({
  id: z.string(),
  type: z.string()
});
const openedFiles = z.array(
  z.object({
    name: z.string(),
    data: z.instanceof(Uint8Array)
  })
);
const items = z.record(z.string(), z.unknown());
const change = z.object({
  oldValue: z.optional(z.unknown()),
  newValue: z.optional(z.unknown())
});
const changes = z.record(z.string(), change);
const delta = z.looseObject({ id: z.number() });
const saveTarget = z.optional(
  z.object({
    token: z.string(),
    name: z.string()
  })
);

function aborted(): never {
  throw new DOMException("The user aborted a request.", "AbortError");
}

/** The page's web APIs over `link`. */
export function createPageApis(link: PageLink) {
  const pending = new Map<string, PromiseWithResolvers<unknown>>();
  const notifications = new Map<string, (type: string) => void>();
  const disposal = new Set<() => void>();
  const storageChanged = new ChromeEvent<[changes: StorageChanges, areaName: "local"]>({ disposal });
  const downloadChanged = new ChromeEvent<[delta: z.infer<typeof delta>]>({ disposal });
  /** Distinct from the ids of this page before a reload. */
  const session = crypto.randomUUID();
  let calls = 0;

  function call({ method, args }: { method: WebMethod; args: unknown }) {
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

  function receive(message: unknown) {
    const answer = response.safeParse(message).data?.[RESPONSE_KEY];
    if (answer !== undefined) {
      const waiting = pending.get(answer.id);
      pending.delete(answer.id);

      if (answer.error === undefined) {
        waiting?.resolve(answer.result);
      } else {
        waiting?.reject(new DOMException(answer.error.message, answer.error.name));
      }

      return;
    }

    const event = hostEvent.safeParse(message).data?.[EVENT_KEY];
    if (event?.type === WebEvent.STORAGE_CHANGED) {
      storageChanged.dispatch(changes.parse(event.detail), "local");
    } else if (event?.type === WebEvent.DOWNLOAD_CHANGED) {
      downloadChanged.dispatch(delta.parse(event.detail));
    } else if (event?.type === WebEvent.NOTIFICATION) {
      const detail = notificationDetail.safeParse(event.detail).data;
      if (detail !== undefined) {
        notifications.get(detail.id)?.(detail.type);
      }
    }
  }

  link.onMessage(receive);

  class Notification extends EventTarget {
    static readonly permission = "granted";

    static async requestPermission() {
      return "granted" as const;
    }

    onshow: ((event: Event) => void) | null = null;
    onclose: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;

    // Positional, as the web's is
    constructor(
      ...[title, options = {}]: [
        title: string,
        options?: {
          body?: string;
          tag?: string;
        }
      ]
    ) {
      super();
      const id = `${session}.n${calls++}`;
      notifications.set(id, type => {
        const event = new Event(type);
        const handlers: Record<string, ((event: Event) => void) | null> = {
          show: this.onshow,
          close: this.onclose,
          error: this.onerror
        };
        handlers[type]?.(event);
        this.dispatchEvent(event);
      });
      void call({
        method: WebMethod.NOTIFY,
        args: {
          id,
          title,
          body: options.body ?? "",
          tag: options.tag ?? ""
        }
      }).catch(() => notifications.get(id)?.("error"));
    }
  }

  return {
    chrome: {
      storage: {
        local: {
          /** Only keys the host allows, so there is no reading of everything. */
          async get(keys: string | string[]) {
            return items.parse(
              await call({
                method: WebMethod.STORAGE_GET,
                args: [keys].flat()
              })
            );
          },
          async set(items: Record<string, unknown>) {
            await call({
              method: WebMethod.STORAGE_SET,
              args: items
            });
          },
          async remove(keys: string | string[]) {
            await call({
              method: WebMethod.STORAGE_REMOVE,
              args: [keys].flat()
            });
          }
        },
        onChanged: storageChanged
      },
      downloads: {
        async download(options: { url: string; filename?: string }) {
          return z.number().parse(
            await call({
              method: WebMethod.DOWNLOAD,
              args: options
            })
          );
        },
        onChanged: downloadChanged
      }
    },
    Notification,
    async showOpenFilePicker({ types, multiple }: Omit<FilePickerOptions, "suggestedName"> = {}) {
      const files = openedFiles.parse(
        await call({
          method: WebMethod.OPEN_FILES,
          args: {
            types,
            multiple
          }
        })
      );
      return (files.length > 0 ? files : aborted()).map(({ name, data }) => ({
        kind: "file" as const,
        name,
        getFile: async () => new File([new Uint8Array(data)], name)
      }));
    },
    /** The handle writes the chosen file, and cannot read it. */
    async showSaveFilePicker({ types, suggestedName }: Omit<FilePickerOptions, "multiple"> = {}) {
      const target = saveTarget.parse(
        await call({
          method: WebMethod.SAVE_FILE,
          args: {
            types,
            suggestedName
          }
        })
      );
      const { token, name } = target ?? aborted();
      return {
        kind: "file" as const,
        name,
        createWritable: () =>
          createWritable({
            initial: new Uint8Array(),
            async commit(data) {
              await call({
                method: WebMethod.WRITE_FILE,
                args: {
                  token,
                  data
                }
              });
            }
          })
      };
    },
    /** In place of `window.open`, which the webview's sandbox ignores. */
    open(url: string | URL) {
      void call({
        method: WebMethod.OPEN,
        args: String(url)
      }).catch((error: unknown) => console.error(error));
      return null;
    }
  };
}
