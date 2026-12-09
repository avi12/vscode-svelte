import * as z from "zod/mini";

// `showOpenFilePicker`, `showSaveFilePicker` and `showDirectoryPicker` over the host's dialogs, as handles on `workspace.fs`
import { createGuard } from "#lib/zod-guard.ts";
import type { EditorHost } from "#web/core/host.ts";
import { isString } from "#web/parity/guards.ts";
import { combine, defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";
import { createPickers } from "#web/standard/pickers.ts";

import { createFiles } from "./files.ts";

const isUrls = createGuard(z.array(z.string()));
const isFolders = createGuard(z.array(z.object({ uri: z.string() })));

async function firstFolder(port: ParityPort) {
  const folders = await port.call(ParityMember.WORKSPACE_FOLDERS, []);
  return isFolders(folders) ? folders[0]?.uri : undefined;
}

/**
 * The three pickers. Differences from the web: a save dialog's `suggestedName` only places it in the first workspace
 * folder, and `types` filter by extension, as VS Code's dialog knows no MIME types.
 */
export function createParityPickers(port: ParityPort) {
  const host: Pick<EditorHost, "files" | "pickOpen" | "pickSave"> = {
    files: createFiles(port),
    async pickOpen({ filters, isFolder, isMany }) {
      const chosen = await port.call(ParityMember.SHOW_OPEN_DIALOG, [
        {
          canSelectFiles: !isFolder,
          canSelectFolders: isFolder,
          canSelectMany: isMany,
          ...(filters && {
            filters
          })
        }
      ]);
      return isUrls(chosen) ? chosen : undefined;
    },
    async pickSave({ filters, suggestedName }) {
      const folder = suggestedName === undefined ? undefined : await firstFolder(port);
      const chosen = await port.call(ParityMember.SHOW_SAVE_DIALOG, [
        {
          ...(filters && {
            filters
          }),
          ...(folder !== undefined &&
            suggestedName !== undefined && {
              defaultUri: `${folder.replace(/\/$/, "")}/${encodeURIComponent(suggestedName)}`
            })
        }
      ]);
      return isString(chosen) ? chosen : undefined;
    }
  };
  return createPickers(host);
}

/** Puts the pickers on `scope`, where the page has none: a webview has no File System Access. */
export function installPickers({ scope, port }: { scope: object; port: ParityPort }) {
  const pickers = createParityPickers(port);
  return combine(
    Object.entries(pickers).map(([key, value]) =>
      defineOn({
        target: scope,
        key,
        value
      })
    )
  );
}
