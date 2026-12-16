// `runtime.setUninstallURL`: the URL is kept in a file of the extension's global storage, which the `vscode:uninstall`
// script of the extension (`uninstall-script.ts`) reads, since no VS Code API exists where that script runs
import * as z from "zod";

import type { EditorHost, HostContext } from "#web/core/host.ts";
import { parseOrThrow } from "#web/core/parse.ts";

/** The file of the global storage folder that holds the URL. */
export const UNINSTALL_FILE = "uninstall-url.json";

/** An `http` or `https` URL; `""` is allowed by {@link uninstallUrlSchema} only. */
const webUrlSchema = z.url({
  protocol: /^https?$/u,
  error: "The uninstall URL must be http or https"
});

/** What `setUninstallURL` takes: a web URL, or `""` to forget the one set. */
const uninstallUrlSchema = z.union([z.literal(""), webUrlSchema]);

/** `runtime.setUninstallURL` for the extension of `context`. */
export function createUninstallUrl({
  host,
  context
}: {
  host: Pick<EditorHost, "files">;
  context: Pick<HostContext, "globalStorageUri">;
}) {
  const root = context.globalStorageUri.toString();

  /**
   * Has `url` opened in the user's browser when the extension is uninstalled, which VS Code notices at its next start;
   * `""` forgets it.
   * @example
   *   await chrome.runtime.setUninstallURL("https://example.com/goodbye");
   */
  return async function setUninstallURL(url: string) {
    const checked = parseOrThrow({
      schema: uninstallUrlSchema,
      input: url
    });
    const file = host.files.join({
      url: root,
      name: UNINSTALL_FILE
    });
    if (checked === "") {
      // Nothing to forget is not a failure
      await Promise.resolve(
        host.files.remove({
          url: file,
          isRecursive: false
        })
      ).catch(() => undefined);
      return;
    }

    await host.files.makeDirectory(root);
    await host.files.write({
      url: file,
      data: new TextEncoder().encode(JSON.stringify({ url: checked }))
    });
  };
}
