// The process that runs the host Vite config's plugins, and compiles what an older V8 refuses, so neither they nor Vite
// load into the extension host. It answers each module as it is done, and says once the config or a file it imports
// differs

import { readFileSync, watch } from "node:fs";
import path from "node:path";

import { createPluginCompiler } from "./compiler.ts";
import type { LoaderMessage } from "./messages.ts";
import type { SidecarMessage } from "./messages.ts";
import type { SidecarParts } from "./messages.ts";

const parts: SidecarParts = JSON.parse(process.argv[2] ?? "{}");

function send(message: SidecarMessage) {
  process.send?.(message);
}

function contentsOf(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** The contents of each watched file when it was last seen. */
const watched: Map<string, string> = new Map();

const folders: Set<string> = new Set();

/** Watches the folders of the files: an editor may replace a file, which ends a watch of the file itself. */
function watchFiles(files: string[]) {
  for (const file of files) {
    if (watched.has(file)) {
      continue;
    }

    watched.set(file, contentsOf(file));
    const folder = path.dirname(file);
    if (folders.has(folder)) {
      continue;
    }

    folders.add(folder);
    watch(folder, () => {
      for (const [known, before] of watched) {
        const now = contentsOf(known);
        // A write may be seen while the file is still empty
        if (now && now !== before) {
          watched.set(known, now);
          send({ isConfigChanged: true });
        }
      }
    });
  }
}

function runSidecar() {
  // Watched before the config loads, so one that does not load is seen mended
  watchFiles(parts.configFile ? [parts.configFile] : []);
  /** The plugins' own watcher requests: an edit of one starts the host modules anew, as one of the config does. */
  const compiling = createPluginCompiler({
    ...parts,
    // This process runs on the extension host's own executable
    v8Version: process.versions.v8,
    send: hot => send({ hot }),
    watch: file => watchFiles([path.resolve(parts.root, file)])
  });
  compiling.then(
    ({ configFiles }) => watchFiles(configFiles),
    // Each module says why
    () => {}
  );

  async function close() {
    const compiler = await compiling.catch(() => undefined);
    await compiler?.close();
    process.exit();
  }

  process.on("message", async (message: LoaderMessage) => {
    if ("isClosing" in message) {
      await close();
      return;
    }

    if ("hot" in message) {
      (await compiling).receive(message.hot);
      return;
    }

    const { requestId, id, source } = message;
    try {
      const { compile } = await compiling;
      send({
        requestId,
        ...(await compile({
          id,
          source
        }))
      });
    } catch (error) {
      send({
        requestId,
        code: null,
        inputs: [],
        error: error instanceof Error ? error.message : String(error)
      });
    }
  });
  // The loader has gone
  process.on("disconnect", () => process.exit());
  return compiling;
}

/** The compiler this process runs for as long as the loader does. */
export const SIDECAR = runSidecar();
