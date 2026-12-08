// A notebook renderer, which for `dev` is a shell that swaps the implementation beside it
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as z from "zod";

import { ModuleFormat } from "#commands/build/format.ts";
import { packageFolderPlugin } from "#commands/build/side/package-folder.ts";
import { hashOf, noStylesheetPlugin, virtualPlugin } from "#commands/build/side/plugins.ts";
import { readManifest } from "#shared/manifest/manifest.ts";

import { buildFile, specifierOf, writeSignal } from "./file.ts";
import type { EntryBuild } from "./file.ts";

const RENDERER_SHELL = fileURLToPath(new URL("../../../../shared/hot/renderer-shell.ts", import.meta.url));
const RENDERER_ENTRY_ID = "virtual:vscode-svelte/renderer";

const renderersSchema = z.looseObject({
  contributes: z
    .looseObject({
      notebookRenderer: z.array(z.looseObject({ entrypoint: z.unknown() })).optional()
    })
    .optional()
});

const extendingSchema = z.looseObject({
  extends: z.string(),
  path: z.string()
});

/** Whether the manifest says the renderer extends another, which hooks into it once and cannot be run again. */
function isExtendingRenderer({ root, entry }: EntryBuild) {
  const { contributes } = readManifest({
    folder: root,
    schema: renderersSchema
  });
  return (contributes?.notebookRenderer ?? []).some(({ entrypoint }) => {
    const found = extendingSchema.safeParse(entrypoint);
    return found.success && path.posix.normalize(found.data.path) === entry.output;
  });
}

/** Builds the renderer, and for `dev` the shell that swaps it. */
export async function buildRenderer(build: EntryBuild) {
  const { entry, root, isDev } = build;
  const isExtending = isDev && isExtendingRenderer(build);
  const isSwapped = isDev && !isExtending;
  if (isExtending) {
    console.warn(
      `Pending until you close and reopen the notebook: ${entry.output} extends another renderer, which VS Code ` +
        "hooks up once"
    );
  }

  const bundle = isSwapped ? `${entry.name}.impl.js` : path.posix.basename(entry.output);
  await buildFile({
    ...build,
    input: entry.file,
    fileName: bundle,
    format: ModuleFormat.ES,
    plugins: [
      noStylesheetPlugin(entry.file),
      packageFolderPlugin({
        root,
        folder: path.posix.dirname(entry.output),
        format: ModuleFormat.ES,
        record: build.record
      })
    ]
  });

  if (!isSwapped) {
    return;
  }

  const versionFile = `${entry.name}.version.json`;
  const parts = JSON.stringify({
    bundle,
    versionFile
  });
  const shell = [
    `import { hotRenderer } from ${specifierOf(RENDERER_SHELL)};`,
    `export const activate = hotRenderer(${parts});`,
    ""
  ].join("\n");
  await buildFile({
    ...build,
    input: RENDERER_ENTRY_ID,
    fileName: path.posix.basename(entry.output),
    format: ModuleFormat.ES,
    plugins: [virtualPlugin(new Map([[RENDERER_ENTRY_ID, shell]]))]
  });
  const written = readFileSync(path.join(root, path.posix.dirname(entry.output), bundle), "utf8");
  writeSignal({
    build,
    fileName: versionFile,
    content: JSON.stringify({ version: hashOf(written) })
  });
}
