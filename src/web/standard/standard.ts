// The web standard APIs the extension host lacks, each over what VS Code has for it
import { mementoBackend, memoryBackend } from "#web/core/backend.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost, HostContext } from "#web/core/host.ts";
import type { KeptState } from "#web/core/kept.ts";

import { directoryHandle } from "./file-handles.ts";
import { createIdleDetectorClass } from "./idle-detector.ts";
import { createNotificationClass } from "./notification.ts";
import { createPickers, nameOfUrl } from "./pickers.ts";
import { Storage } from "./storage.ts";

const LOCAL_STORAGE_PREFIX = "web.localStorage.";
/** What `window.open` opens. */
const OPENABLE_SCHEMES = new Set(["http:", "https:", "mailto:"]);
/** A badge without a number. */
const BADGE_DOT = "\u25CF";

/** The web standard APIs for one generation. */
export function createStandard({
  disposal,
  host,
  context,
  state,
  setBadgeText
}: {
  disposal: Disposal;
  host: EditorHost;
  context: HostContext;
  state: KeptState;
  /** The badge of the extension's status bar item. */
  setBadgeText(text: string): Promise<void>;
}) {
  const root = context.globalStorageUri.toString();

  return {
    localStorage: new Storage(
      mementoBackend({
        memento: context.globalState,
        prefix: LOCAL_STORAGE_PREFIX
      })
    ),
    sessionStorage: new Storage(memoryBackend(state.sessionStorageItems)),
    navigator: {
      /** The Badging API, on the status bar item: no number is a dot, and 0 clears it. */
      async setAppBadge(contents?: number) {
        if (contents === undefined) {
          await setBadgeText(BADGE_DOT);
          return;
        }

        const isCount = Number.isSafeInteger(contents) && contents >= 0;
        if (!isCount) {
          throw new TypeError(`A badge is a count, not ${contents}`);
        }

        await setBadgeText(contents === 0 ? "" : String(contents));
      },
      clearAppBadge: async () => setBadgeText(""),
      clipboard: {
        readText: async () => host.readClipboard(),
        writeText: async (text: string) => host.writeClipboard(String(text))
      },
      get language() {
        return host.language();
      },
      get languages() {
        return [host.language()];
      },
      storage: {
        /** The origin private file system: the extension's global storage folder. */
        async getDirectory() {
          await host.files.makeDirectory(root);
          return directoryHandle({
            files: host.files,
            url: root,
            name: nameOfUrl(root)
          });
        }
      }
    },
    Notification: createNotificationClass({
      host,
      tags: state.notificationTags
    }),
    /** As `window.open` with `noopener`: in the user's browser or mail program, answering `null`. */
    open(url: string | URL) {
      const parsed = new URL(url);
      if (!OPENABLE_SCHEMES.has(parsed.protocol)) {
        throw new DOMException(`${parsed.protocol} URLs are not opened`, "SecurityError");
      }

      void host.openExternal(parsed.href);
      return null;
    },
    ...createPickers(host),
    IdleDetector: createIdleDetectorClass({
      disposal,
      host
    })
  };
}
