// Adds the TypeScript server plugins to a VSIX. tsserver resolves them from `node_modules` of the extension folder,
// which `vsce package --no-dependencies` leaves out whatever `.vscodeignore` says
import { createWriteStream } from "node:fs";
import { rename } from "node:fs/promises";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";

import { openPromise } from "yauzl";
import { ZipFile } from "yazl";

import { PluginFile } from "#shared/typescript-plugin.ts";

/** The folder of a VSIX that holds the extension's files. */
const EXTENSION_FOLDER = "extension";
/** A ZIP entry keeps the Unix mode in the high half of its external attributes. */
const MODE_SHIFT = 16;

/** The files of a built plugin's folder that ship, by their names in a VSIX. */
function pluginEntries(entry: string) {
  const folder = path.dirname(entry);
  return [PluginFile.ENTRY, PluginFile.MANIFEST].map(file => ({
    file: path.join(folder, file),
    name: [EXTENSION_FOLDER, "node_modules", path.basename(folder), file].join("/")
  }));
}

/** Rewrites `vsix` with the plugins built to `entries`, each its `index.js`. */
export async function addPlugins({ vsix, entries }: { vsix: string; entries: readonly string[] }) {
  const partial = `${vsix}.${process.pid}`;
  const next = new ZipFile();
  const written = pipeline(next.outputStream, createWriteStream(partial));
  const source = await openPromise(vsix, { lazyEntries: true });
  for await (const entry of source.eachEntry()) {
    const content = await buffer(await source.openReadStreamPromise(entry));
    const mode = entry.externalFileAttributes >>> MODE_SHIFT;
    next.addBuffer(content, entry.fileName, {
      mtime: entry.getLastModDate(),
      ...(mode === 0 ? {} : { mode })
    });
  }

  for (const { file, name } of entries.flatMap(pluginEntries)) {
    next.addFile(file, name);
  }

  next.end();
  await written;
  await rename(partial, vsix);
}
