// What of `vscode-svelte/web` needs Node, in a web extension host: each says why it is not there once it is used
import * as z from "zod";

import type { createDownloads as nodeDownloads } from "#web/chrome/downloads/downloads.ts";
import type { serveDevicePage as nodeDevicePage } from "#web/device-page/device-page.ts";

/** Why each is missing in a web worker. */
export const WEB_HOST_MISSING = {
  DOWNLOADS:
    "chrome.downloads is not available in a web extension host: VS Code gives it no file system path or Downloads " +
    "folder; write with vscode.workspace.fs instead",
  DEVICE_PAGE:
    "devicePage is not available in a web extension host: a web worker cannot listen on a port to serve the page"
} as const;

/** Stands for any member, which may be read and passed on, and throws `why` once called. */
function missing(why: string) {
  const stand: object = new Proxy(() => {}, {
    get: () => missing(why),
    apply() {
      throw new Error(why);
    }
  });
  return stand;
}

const downloadsSchema = z.custom<ReturnType<typeof nodeDownloads>>();

/** `chrome.downloads` whose every call throws why. */
export function createDownloads(_parts: Parameters<typeof nodeDownloads>[0]) {
  return downloadsSchema.parse(missing(WEB_HOST_MISSING.DOWNLOADS));
}

/** Rejects with why. */
export async function serveDevicePage(_parts: Parameters<typeof nodeDevicePage>[0]) {
  return z
    .custom<Awaited<ReturnType<typeof nodeDevicePage>>>()
    .parse(await Promise.reject(new Error(WEB_HOST_MISSING.DEVICE_PAGE)));
}
