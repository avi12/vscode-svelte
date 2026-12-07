// A Markdown preview script, which for `dev` ends its older run before it takes over
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as z from "zod";

import { ModuleFormat } from "#commands/build/format.ts";
import { packageFolderPlugin } from "#commands/build/side/package-folder.ts";
import { hashOf, virtualPlugin } from "#commands/build/side/plugins.ts";
import { PREVIEW_REGISTRY } from "#shared/hot/preview-client.ts";
import { readManifest } from "#shared/manifest/manifest.ts";
import type { SideEntry } from "#shared/side-entries.ts";

import { buildFile, specifierOf, writeSignal } from "./file.ts";
import type { EntryBuild } from "./file.ts";

const PREVIEW_CLIENT = fileURLToPath(new URL("../../../../shared/hot/preview-client.ts", import.meta.url));
const RETIRE_ENTRY_ID = "virtual:vscode-svelte/retire";
const PREVIEW_ENTRY_ID = "virtual:vscode-svelte/preview";
/** Replaced by the hash of the script it is in. */
const VERSION_PLACEHOLDER = "__vscodeSveltePreviewVersion__";

/** The script wrapped so a newer run first ends the older, then takes its place. */
function previewModules({ name, file }: SideEntry) {
  const client = specifierOf(PREVIEW_CLIENT);
  const named = JSON.stringify(name);
  return new Map([
    [RETIRE_ENTRY_ID, `import { retire } from ${client};\nretire(${named});\n`],
    [
      PREVIEW_ENTRY_ID,
      [
        `import "${RETIRE_ENTRY_ID}";`,
        `import * as script from ${specifierOf(file)};`,
        `import { follow } from ${client};`,
        `follow({ name: ${named}, version: "${VERSION_PLACEHOLDER}", dispose: Reflect.get(script, "dispose") });`,
        ""
      ].join("\n")
    ]
  ]);
}

const stylesSchema = z.looseObject({
  contributes: z.looseObject({ "markdown.previewStyles": z.array(z.string()).optional() }).optional()
});

function warnUnlinkedStyles({ root, styles }: { root: string; styles: string }) {
  const { contributes } = readManifest({
    folder: root,
    schema: stylesSchema
  });
  const linked = contributes?.["markdown.previewStyles"] ?? [];
  if (!linked.some(file => path.posix.normalize(file) === styles)) {
    console.warn(`contributes["markdown.previewStyles"] does not name ./${styles}, so the preview shows no styles`);
  }
}

/** Builds the script and its styles, and for `dev` the file that announces their versions. */
export async function buildPreview(build: EntryBuild) {
  const { entry, root, isDev } = build;
  let version = "";
  await buildFile({
    ...build,
    input: isDev ? PREVIEW_ENTRY_ID : entry.file,
    fileName: path.posix.basename(entry.output),
    format: ModuleFormat.IIFE,
    plugins: [
      packageFolderPlugin({
        root,
        folder: path.posix.dirname(entry.output),
        format: ModuleFormat.IIFE,
        record: build.record
      }),
      ...(isDev
        ? [
            virtualPlugin(previewModules(entry)),
            {
              name: "vscode-svelte:preview-version",
              renderChunk(code: string) {
                version = hashOf(code);
                return code.replace(VERSION_PLACEHOLDER, version);
              }
            }
          ]
        : [])
    ]
  });
  const styles = entry.output.replace(/js$/u, "css");
  const hasStyles = build.record.outputs.has(styles) && existsSync(path.join(root, styles));
  if (hasStyles) {
    warnUnlinkedStyles({
      root,
      styles
    });
  }

  if (!isDev) {
    return;
  }

  const versions = JSON.stringify({
    script: version,
    style: hasStyles ? hashOf(readFileSync(path.join(root, styles), "utf8")) : ""
  });
  const registry = `globalThis[${JSON.stringify(PREVIEW_REGISTRY)}]`;
  writeSignal({
    build,
    fileName: `${entry.name}.version.js`,
    content: `${registry}?.announce(${JSON.stringify(entry.name)}, ${versions});\n`
  });
}
