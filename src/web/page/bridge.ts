// The host's end of what pages may ask of the web APIs. Nothing is allowed unless the extension names it
import { randomUUID } from "node:crypto";

import * as z from "zod";

import type { createDownloads } from "#web/chrome/downloads/downloads.ts";
import type { createStorage } from "#web/chrome/storage/storage.ts";
import type { Disposal } from "#web/core/event.ts";
import type { Disposable, EditorHost } from "#web/core/host.ts";
import { filtersOf, nameOfUrl } from "#web/standard/pickers.ts";
import type { createStandard } from "#web/standard/standard.ts";

import { EVENT_KEY, REQUEST_KEY, RESPONSE_KEY, WebEvent, WebMethod } from "./protocol.ts";

/** What a page may do; everything left out is refused. */
export interface WebAllowance {
  /** The `chrome.storage.local` keys the page may read, write and watch. Name no key that holds a secret. */
  storageKeys?: readonly string[];
  /** The origins, such as `https://example.com`, the page may download from. */
  downloadOrigins?: readonly string[];
  notifications?: boolean;
  openFilePicker?: boolean;
  saveFilePicker?: boolean;
  /** `open` of `http`, `https` and `mailto` URLs. */
  open?: boolean;
}

/** What the bridge uses of a `Webview`. */
export interface BridgedWebview {
  postMessage(message: unknown): PromiseLike<boolean>;
  onDidReceiveMessage(listener: (message: unknown) => void): Disposable;
}

/** What the bridge answers with. */
export interface BridgeParts {
  disposal: Disposal;
  webview: BridgedWebview;
  allow: WebAllowance;
  host: Pick<EditorHost, "pickOpen" | "pickSave" | "files">;
  storage: ReturnType<typeof createStorage>;
  downloads: Pick<ReturnType<typeof createDownloads>, "download" | "onChanged">;
  standard: ReturnType<typeof createStandard>;
  /** The files a webview's user chose to save to, by token; they outlive hot swaps. */
  saveTargets: WeakMap<object, Map<string, string>>;
}

const request = z.object({
  [REQUEST_KEY]: z.object({
    id: z.string(),
    method: z.enum(WebMethod),
    args: z.unknown()
  })
});

const keys = z.array(z.string());
const entries = z.record(z.string(), z.unknown());
const download = z.strictObject({
  url: z.url(),
  filename: z.string().optional()
});
const notification = z.strictObject({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  tag: z.string()
});
const picker = z.strictObject({
  types: z
    .array(
      z.strictObject({
        description: z.string().optional(),
        accept: z.record(z.string(), z.union([z.string(), z.array(z.string())]))
      })
    )
    .optional(),
  multiple: z.boolean().optional(),
  suggestedName: z.string().optional()
});
const writing = z.strictObject({
  token: z.string(),
  data: z.instanceof(Uint8Array)
});

function refuse(what: string): never {
  throw new DOMException(`The page may not ${what}`, "NotAllowedError");
}

/** Answers one page's calls within `allow`, until the generation ends. */
export function serveWebview({
  disposal,
  webview,
  allow,
  host,
  storage,
  downloads,
  standard,
  saveTargets
}: BridgeParts) {
  const allowedKeys = new Set(allow.storageKeys);
  const started = new Set<number>();
  const targets = saveTargets.get(webview) ?? new Map<string, string>();
  saveTargets.set(webview, targets);

  function emit({ type, detail }: { type: string; detail: unknown }) {
    void webview.postMessage({
      [EVENT_KEY]: {
        type,
        detail
      }
    });
  }

  function checkedKeys(given: string[]) {
    const denied = given.find(key => !allowedKeys.has(key));
    return denied === undefined ? given : refuse(`use the stored key "${denied}"`);
  }

  const handlers: Record<WebMethod, (args: unknown) => Promise<unknown>> = {
    [WebMethod.STORAGE_GET]: async args => storage.local.get(checkedKeys(keys.parse(args))),
    async [WebMethod.STORAGE_SET](args) {
      const given = entries.parse(args);
      checkedKeys(Object.keys(given));
      await storage.local.set(given);
    },
    [WebMethod.STORAGE_REMOVE]: async args => storage.local.remove(checkedKeys(keys.parse(args))),
    async [WebMethod.DOWNLOAD](args) {
      const given = download.parse(args);
      const { origin } = new URL(given.url);
      if (!allow.downloadOrigins?.includes(origin)) {
        refuse(`download from ${origin}`);
      }

      const id = await downloads.download({
        url: given.url,
        ...(given.filename !== undefined && {
          filename: given.filename
        })
      });
      started.add(id);
      return id;
    },
    async [WebMethod.NOTIFY](args) {
      if (!allow.notifications) {
        refuse("show notifications");
      }

      const { id, title, body, tag } = notification.parse(args);
      const shown = new standard.Notification(title, {
        body,
        tag
      });
      for (const type of ["show", "close", "error"]) {
        shown.addEventListener(type, () =>
          emit({
            type: WebEvent.NOTIFICATION,
            detail: {
              id,
              type
            }
          })
        );
      }
    },
    async [WebMethod.OPEN_FILES](args) {
      if (!allow.openFilePicker) {
        refuse("open files");
      }

      const given = picker.parse(args);
      const chosen = await host.pickOpen({
        filters: filtersOf(JSON.parse(JSON.stringify(given))),
        isFolder: false,
        isMany: given.multiple ?? false
      });
      return Promise.all(
        (chosen ?? []).map(async url => ({
          name: nameOfUrl(url),
          data: await host.files.read(url)
        }))
      );
    },
    async [WebMethod.SAVE_FILE](args) {
      if (!allow.saveFilePicker) {
        refuse("save files");
      }

      const given = picker.parse(args);
      const url = await host.pickSave({
        filters: filtersOf(JSON.parse(JSON.stringify(given))),
        suggestedName: given.suggestedName
      });
      if (url === undefined) {
        return undefined;
      }

      const token = randomUUID();
      targets.set(token, url);
      return {
        token,
        name: nameOfUrl(url)
      };
    },
    // The page names a file only by the token of one the user chose
    async [WebMethod.WRITE_FILE](args) {
      const { token, data } = writing.parse(args);
      const url = targets.get(token) ?? refuse("write a file the user did not choose");
      await host.files.write({
        url,
        data
      });
    },
    async [WebMethod.OPEN](args) {
      if (!allow.open) {
        refuse("open links");
      }

      standard.open(z.string().parse(args));
    }
  };

  const subscription = webview.onDidReceiveMessage(message => {
    const parsed = request.safeParse(message).data?.[REQUEST_KEY];
    if (parsed === undefined) {
      return;
    }

    const { id, method, args } = parsed;
    void handlers[method](args).then(
      result =>
        webview.postMessage({
          [RESPONSE_KEY]: {
            id,
            result
          }
        }),
      (error: unknown) =>
        webview.postMessage({
          [RESPONSE_KEY]: {
            id,
            error: {
              name: error instanceof Error ? error.name : "Error",
              message: error instanceof Error ? error.message : String(error)
            }
          }
        })
    );
  });

  function relayStorage(changes: Parameters<Parameters<typeof storage.local.onChanged.addListener>[0]>[0]) {
    const visible = Object.entries(changes).filter(([key]) => allowedKeys.has(key));
    if (visible.length > 0) {
      emit({
        type: WebEvent.STORAGE_CHANGED,
        detail: Object.fromEntries(visible)
      });
    }
  }

  function relayDownload(delta: Parameters<Parameters<typeof downloads.onChanged.addListener>[0]>[0]) {
    if (started.has(delta.id)) {
      // Where the file lies on disk is not the page's to know
      const visible = Object.fromEntries(Object.entries(delta).filter(([key]) => key !== "filename"));
      emit({
        type: WebEvent.DOWNLOAD_CHANGED,
        detail: visible
      });
    }
  }

  storage.local.onChanged.addListener(relayStorage);
  downloads.onChanged.addListener(relayDownload);

  function dispose() {
    subscription.dispose();
    storage.local.onChanged.removeListener(relayStorage);
    downloads.onChanged.removeListener(relayDownload);
  }

  disposal.add(dispose);
  return { dispose };
}
