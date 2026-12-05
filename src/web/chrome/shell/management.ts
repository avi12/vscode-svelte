// `chrome.management`'s reading calls over `extensions.all`, which holds the enabled extensions only
import * as z from "zod";

import type { EditorHost, HostExtension } from "#web/core/host.ts";

const manifest = z.looseObject({
  name: z.string().default(""),
  displayName: z.string().optional(),
  description: z.string().default(""),
  version: z.string().default("")
});

function describe({ id, packageJSON }: HostExtension) {
  const { name, displayName, description, version } = manifest.parse(packageJSON);
  return {
    id,
    name: displayName ?? name,
    shortName: name,
    description,
    version,
    enabled: true,
    type: "extension" as const
  };
}

/** `chrome.management` for the extension `selfId`. */
export function createManagement({ host, selfId }: { host: Pick<EditorHost, "extensions">; selfId: string }) {
  async function get(id: string) {
    const found = host.extensions().find(extension => extension.id.toLowerCase() === id.toLowerCase());
    if (found === undefined) {
      throw new Error(`Failed to find extension with id ${id}.`);
    }

    return describe(found);
  }

  return {
    get,
    getSelf: () => get(selfId),
    async getAll() {
      return host.extensions().map(describe);
    }
  };
}
