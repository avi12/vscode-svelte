// `chrome.management` over `extensions.all`, which holds the enabled extensions only
import type { Disposal } from "#web/core/event.ts";
import { ChromeEvent } from "#web/core/event.ts";
import type { EditorHost, HostExtension } from "#web/core/host.ts";

import { watchExtensions } from "./management-changes.ts";
import { ExtensionInstallType, extensionManifestSchema, PluginChange } from "./management-types.ts";
import type { ExtensionInfo } from "./management-types.ts";

/** One extension as `chrome.management` shows it. */
function describeExtension({
  extension,
  isDevelopment = false
}: {
  extension: HostExtension;
  isDevelopment?: boolean;
}) {
  const { name, displayName, description, version, publisher, isBuiltin } = extensionManifestSchema.parse(
    extension.packageJSON
  );
  let installType: ExtensionInstallType = ExtensionInstallType.NORMAL;
  if (isBuiltin) {
    installType = ExtensionInstallType.OTHER;
  } else if (isDevelopment) {
    installType = ExtensionInstallType.DEVELOPMENT;
  }

  const info: ExtensionInfo = {
    id: extension.id,
    name: displayName ?? name,
    shortName: name,
    description,
    version,
    enabled: true,
    type: "extension",
    installType,
    vendor: publisher
  };
  return info;
}

/** `chrome.management` for the extension `selfId`. */
export function createManagement({
  disposal,
  host,
  selfId,
  isDevelopment = false
}: {
  disposal: Disposal;
  host: Pick<EditorHost, "extensions" | "onDidChangeExtensions" | "files">;
  selfId: string;
  isDevelopment?: boolean;
}) {
  function describeOne(extension: HostExtension) {
    return describeExtension({
      extension,
      isDevelopment: isDevelopment && extension.id.toLowerCase() === selfId.toLowerCase()
    });
  }

  async function get(id: string) {
    const found = host.extensions().find(extension => extension.id.toLowerCase() === id.toLowerCase());
    if (found === undefined) {
      throw new Error(`Failed to find extension with id ${id}.`);
    }

    return describeOne(found);
  }

  const changes = watchExtensions({
    host,
    describe: describeOne
  });
  function infoEvent(change: Parameters<typeof changes.info>[0]["change"]) {
    return new ChromeEvent<[info: ExtensionInfo]>({
      disposal,
      source: emit =>
        changes.info({
          change,
          emit
        })
    });
  }
  const uninstalled = new ChromeEvent<[id: string]>({
    disposal,
    source: emit => changes.uninstalled(emit)
  });

  return {
    get,
    getSelf: () => get(selfId),
    async getAll() {
      return host.extensions().map(describeOne);
    },
    /** An extension appeared that was not seen before. */
    onInstalled: infoEvent(PluginChange.INSTALLED),
    /** An extension left, and its folder is gone: the listener gets its id. */
    onUninstalled: uninstalled,
    /** An extension that had left came back. */
    onEnabled: infoEvent(PluginChange.ENABLED),
    /** An extension left, and its folder is still there. */
    onDisabled: infoEvent(PluginChange.DISABLED)
  };
}
