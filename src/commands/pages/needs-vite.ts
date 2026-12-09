// Whether `vscode-web` cannot serve the pages: their Vite config or PostCSS config would shape what runs. The imports
// only Vite compiles are found by `vscode-dev`, which reads every source anyway
import { existsSync } from "node:fs";
import path from "node:path";

import { devSettingsOf } from "#commands/vite-config.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

/** Where `postcss-load-config` looks. */
const POSTCSS_CONFIGS = [
  ".postcssrc",
  ".postcssrc.json",
  ".postcssrc.yaml",
  ".postcssrc.yml",
  ".postcssrc.js",
  ".postcssrc.cjs",
  ".postcssrc.mjs",
  ".postcssrc.ts",
  "postcss.config.js",
  "postcss.config.cjs",
  "postcss.config.mjs",
  "postcss.config.ts",
  "postcss.config.cts",
  "postcss.config.mts"
];

/** Whether the config as written holds a plugin or an option `vscode-web` cannot honour. */
export function isConfigForVite({ file, root, written }: Parameters<typeof devSettingsOf>[0]) {
  try {
    devSettingsOf({
      file,
      root,
      written
    });
    return false;
  } catch {
    return true;
  }
}

/** Whether the pages of the extension in `root`, in `folder`, with the Vite config `file`, need Vite. */
export async function isViteNeeded({
  importVite,
  root,
  folder,
  file
}: {
  importVite: () => Promise<Vite>;
  root: string;
  folder: string;
  file: string | undefined;
}) {
  const isPostcssConfigured = [root, folder].some(place =>
    POSTCSS_CONFIGS.some(name => existsSync(path.join(place, name)))
  );
  if (isPostcssConfigured) {
    return true;
  }

  if (file === undefined) {
    return false;
  }

  const vite = await importVite();
  const loaded = await vite.loadConfigFromFile(
    {
      command: "serve",
      mode: "development"
    },
    file,
    root
  );
  return isConfigForVite({
    file,
    root,
    written: loaded?.config
  });
}
