// `showOpenFilePicker`, `showSaveFilePicker` and `showDirectoryPicker` over VS Code's dialogs
import type { EditorHost } from "#web/core/host.ts";

import { directoryHandle, fileHandle } from "./file-handles.ts";

/** The options of the file pickers a dialog can honor. */
export interface FilePickerOptions {
  types?: {
    description?: string;
    accept: Record<string, string | string[]>;
  }[];
  multiple?: boolean;
  suggestedName?: string;
}

/** The dialog's filters; it knows extensions, not MIME types. */
export function filtersOf({ types }: FilePickerOptions) {
  if (types === undefined) {
    return undefined;
  }

  return Object.fromEntries(
    types.map(({ description = "Files", accept }) => [
      description,
      Object.values(accept)
        .flat()
        .map(extension => extension.replace(/^\./, ""))
    ])
  );
}

/** The last name of a URI, decoded. */
export function nameOfUrl(url: string) {
  return decodeURIComponent(new URL(url).pathname.replace(/\/$/, "").split("/").at(-1) ?? "");
}

function aborted(): never {
  throw new DOMException("The user aborted a request.", "AbortError");
}

/** The three pickers over the host's dialogs. */
export function createPickers(host: Pick<EditorHost, "pickOpen" | "pickSave" | "files">) {
  function handleParts(url: string) {
    return {
      files: host.files,
      url,
      name: nameOfUrl(url)
    };
  }

  return {
    async showOpenFilePicker(options: FilePickerOptions = {}) {
      const chosen = await host.pickOpen({
        filters: filtersOf(options),
        isFolder: false,
        isMany: options.multiple ?? false
      });
      return (chosen?.length ? chosen : aborted()).map(url => fileHandle(handleParts(url)));
    },
    async showSaveFilePicker(options: FilePickerOptions = {}) {
      const chosen = await host.pickSave({
        filters: filtersOf(options),
        suggestedName: options.suggestedName
      });
      return fileHandle(handleParts(chosen ?? aborted()));
    },
    async showDirectoryPicker() {
      const chosen = await host.pickOpen({
        filters: undefined,
        isFolder: true,
        isMany: false
      });
      return directoryHandle(handleParts(chosen?.[0] ?? aborted()));
    }
  };
}
