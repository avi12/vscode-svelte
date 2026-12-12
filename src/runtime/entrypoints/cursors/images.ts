// Reads the images that the values of a `cursor` declaration name: from a file, from a `data:` URI or from the table
// of named cursors, each file once until it changes
import type * as vscodeTypes from "vscode";
import type { TextDocument, Uri } from "vscode";

import type { CursorDefinition } from "#entrypoint/registrations/cursors.ts";

import { cursorKindOf } from "./image-info.ts";
import type { CursorImage } from "./preview.ts";
import type { CursorItem } from "./scan.ts";
import { cursorImageKindOfData, CursorOrigin, cursorSourceUri } from "./source.ts";

/**
 * The reader of cursor images: `imageOf` answers the image and hotspot of one value, `forget` drops what was read.
 *
 * @example
 * const images = createCursorImages({ vscode, table: {}, extensionUri });
 * await images.imageOf({ item, document }); // { image, hotspot } or undefined
 */
export function createCursorImages({
  vscode,
  table,
  extensionUri
}: {
  vscode: typeof vscodeTypes;
  table: Record<string, CursorDefinition>;
  extensionUri: Uri;
}) {
  const files = new Map<string, Promise<CursorImage | undefined>>();

  function readFile(uri: Uri) {
    const key = uri.toString();
    const cached = files.get(key);
    if (cached) {
      return cached;
    }

    const kind = cursorKindOf(uri.path);
    const read = (async () => {
      if (!kind) {
        return undefined;
      }

      try {
        return {
          kind,
          bytes: await vscode.workspace.fs.readFile(uri)
        } satisfies CursorImage;
      } catch {
        return undefined;
      }
    })();
    files.set(key, read);
    return read;
  }

  async function imageOf({ item, document }: { item: CursorItem; document: TextDocument }) {
    const named: CursorDefinition | undefined = item.keyword === undefined ? undefined : table[item.keyword];
    if (named) {
      const uri = cursorSourceUri({
        vscode,
        path: named.image,
        origin: CursorOrigin.EXTENSION,
        document,
        extensionUri
      });
      return {
        image: uri ? await readFile(uri) : undefined,
        hotspot: named.hotspot
      };
    }

    const { url } = item;
    if (url === undefined) {
      return undefined;
    }

    const data = cursorImageKindOfData(url);
    if (data) {
      return {
        image: data,
        hotspot: item.hotspot
      };
    }

    const uri = cursorSourceUri({
      vscode,
      path: url,
      origin: CursorOrigin.DOCUMENT,
      document,
      extensionUri
    });
    return uri
      ? {
          image: await readFile(uri),
          hotspot: item.hotspot
        }
      : undefined;
  }

  return {
    imageOf,
    forget() {
      files.clear();
    }
  };
}
