// @ts-check
// The process that runs the host Vite config's plugins, so neither they nor Vite load into the extension host. It
// answers each module as it is done, and says once the config or a file it imports differs
"use strict";
const { readFileSync, watch } = require("node:fs");
const path = require("node:path");
const { createPluginCompiler } = require("./compiler.cjs");

/** @typedef {import("./messages.cjs").LoaderMessage} LoaderMessage */
/** @typedef {import("./messages.cjs").SidecarMessage} SidecarMessage */

/** @type {import("./messages.cjs").SidecarParts} */
const parts = JSON.parse(process.argv[2] ?? "{}");

/** @param {SidecarMessage} message */
function send(message) {
  process.send?.(message);
}

/** @param {string} file */
function contentsOf(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** The contents of each watched file when it was last seen. @type {Map<string, string>} */
const watched = new Map();
/** @type {Set<string>} */
const folders = new Set();

/** Watches the folders of the files: an editor may replace a file, which ends a watch of the file itself. */
function watchFiles(/** @type {string[]} */ files) {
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

// Watched before the config loads, so one that does not load is seen mended
watchFiles(parts.configFile ? [parts.configFile] : []);
/** The plugins' own watcher requests: an edit of one starts the host modules anew, as one of the config does. */
const compiling = createPluginCompiler({
  ...parts,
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

process.on("message", async (/** @type {LoaderMessage} */ message) => {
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
