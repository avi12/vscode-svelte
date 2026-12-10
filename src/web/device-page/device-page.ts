import { subscribe } from "#web/core/channel.ts";
// A page of the extension in VS Code's integrated browser, where the standard device APIs work: VS Code asks the user
// for the camera, microphone or location itself, and shows its own chooser for USB, serial, HID and Bluetooth
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost } from "#web/core/host.ts";
import type { BridgedWebview } from "#web/page/bridge.ts";
import { encodeMessage } from "#web/page/wire.ts";

import type { DeviceFeature } from "./features.ts";
import { answerWith, FILES_PATH } from "./requests.ts";
import { closeServer, listen, localOrigin } from "./server.ts";
import type { DeviceServer } from "./server.ts";

/** VS Code's own command that opens its integrated browser. */
const OPEN_BROWSER_COMMAND = "workbench.action.browser.open";

/** A page to serve to the integrated browser. */
export interface DevicePageOptions {
  /** The page's folder in the entrypoints folder, as for a webview. */
  page: string;
  /** The device APIs the page may ask for; none when omitted. */
  allow?: readonly DeviceFeature[];
}

/** What `devicePage` answers with. */
interface Parts {
  disposal: Disposal;
  host: EditorHost;
  servers: Map<string, Promise<DeviceServer>>;
}

/** The page's server, started once; a start that failed is forgotten, so the next call tries again. */
async function serverOf({ servers, page }: Pick<Parts, "servers"> & { page: string }) {
  const serving = servers.get(page) ?? listen();
  servers.set(page, serving);

  function forget() {
    if (servers.get(page) === serving) {
      servers.delete(page);
    }
  }

  try {
    return {
      entry: await serving,
      forget
    };
  } catch (error) {
    forget();
    throw error;
  }
}

/** Serves `page`, taking over from the generation before; nothing shows until `show`. */
export async function serveDevicePage({ disposal, host, servers, page, allow = [] }: Parts & DevicePageOptions) {
  let isOver = false;
  const releases: (() => void)[] = [];

  /** Ends this generation's listeners; the server and the open page stay. */
  function dispose() {
    isOver = true;
    for (const release of releases.splice(0)) {
      release();
    }
  }

  // Before the first await: the generation may end while the server starts
  disposal.add(dispose);
  const { entry, forget } = await serverOf({
    servers,
    page
  });
  const local = localOrigin(entry);
  const url = await host.externalUrl(`${local}/${entry.token}/`);
  const handle = answerWith({
    entry,
    host,
    allow,
    origins: [local, new URL(url).origin],
    shell: () =>
      host.pageShell({
        page,
        base: `${new URL(url).href}${FILES_PATH}`
      })
  });
  // A generation that has ended must not take the page back from the one after it
  if (!isOver) {
    entry.handle = handle;
  }

  const subscriptions = new Set<(isDisposal: boolean) => void>();
  releases.push(() => {
    for (const unsubscribe of subscriptions) {
      unsubscribe(true);
    }

    subscriptions.clear();

    if (entry.handle === handle) {
      entry.handle = undefined;
    }
  });

  const webview: BridgedWebview = {
    async postMessage(message) {
      const line = `data: ${encodeMessage(message)}\n\n`;
      for (const client of entry.clients) {
        client.write(line);
      }

      return entry.clients.size > 0;
    },
    onDidReceiveMessage(listener) {
      if (isOver) {
        return { dispose: () => undefined };
      }

      const unsubscribe = subscribe({
        channel: entry.incoming,
        listener
      });
      subscriptions.add(unsubscribe);
      return {
        dispose() {
          subscriptions.delete(unsubscribe);
          unsubscribe(false);
        }
      };
    }
  };

  return {
    /** Messages to and from the page, as a `Webview` has them: give it to `serveWebview`. */
    webview,
    /** The page's address; whoever has it reaches the page's host, so keep it to the integrated browser. */
    url,
    /** Whether the page is open now. */
    get isOpen() {
      return entry.clients.size > 0;
    },
    /** Opens the page, or reveals it where it is open, without loading it anew. */
    async show({ isBeside = false }: { isBeside?: boolean } = {}) {
      // A `url` would navigate the open tab, which loads the page anew and ends its streams
      const target = entry.clients.size > 0 ? { reuseUrlFilter: `${url}**` } : { url };
      await host.executeCommand({
        command: OPEN_BROWSER_COMMAND,
        args: [
          {
            ...target,
            openToSide: isBeside
          }
        ]
      });
    },
    /** Ends the server; the next `devicePage` of `page` has a new address, which VS Code asks about anew. */
    close() {
      dispose();
      disposal.delete(dispose);
      forget();
      closeServer(entry);
    }
  };
}
