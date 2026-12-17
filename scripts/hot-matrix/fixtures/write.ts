import { copyFile, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

// Writes the fixture extensions into temporary folders, installed once as a packaged extension would be
import { hostFiles } from "./host.ts";
import { FIXTURE } from "./ids.ts";
import { fixtureManifest } from "./manifest.ts";
import { pageFiles } from "./page.ts";
import { assetFiles, themeFiles } from "./theme.ts";
import { themeManifest } from "./theme.ts";

const REPOSITORY = path.resolve(import.meta.dirname, "..", "..", "..");
/** The packages the fixture links, each from the example that depends on it, to build its pages. */
const LINKED = {
  vite: "counter-view",
  svelte: "counter-view",
  "@sveltejs/vite-plugin-svelte": "counter-view",
  zod: "counter-view",
  three: "graphics"
};

function devConfig(port: number) {
  return `import { defineConfig } from "vscode-svelte/config";

export default defineConfig({ dev: { server: { port: ${port} } } });
`;
}
const VITE_CONFIG = `import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [svelte()] });
`;
export function tsconfigOf(alias: string) {
  return `${JSON.stringify({
    compilerOptions: {
      paths: {
        "@/*": ["./*"],
        "#alias/*": [`./utils/${alias}/*`]
      }
    }
  })}\n`;
}

/** Writes each file of `files`, by its path from `root`. */
export async function writeAll({ root, files }: { root: string; files: Record<string, string> }) {
  await Promise.all(
    Object.entries(files).map(async ([file, text]) => {
      const target = path.join(root, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, text);
    })
  );
}

/** A junction, which needs no privilege; nothing here ever deletes through one. */
async function link({ from, to }: { from: string; to: string }) {
  await mkdir(path.dirname(to), { recursive: true });
  await symlink(from, to, "junction");
}

async function installOnce({ extensions, name, manifest }: { extensions: string; name: string; manifest: object }) {
  const installed = path.join(extensions, `${FIXTURE.PUBLISHER}.${name}-${FIXTURE.VERSION}`);
  await writeAll({
    root: installed,
    files: {
      "package.json": JSON.stringify(manifest)
    }
  });
  return installed;
}

/** The code extension in `base`, with its installed copy in `extensions`. */
export async function writeFixture({ base, extensions, port }: { base: string; extensions: string; port: number }) {
  const root = path.join(base, "fixture");
  await writeAll({
    root,
    files: {
      "package.json": `${JSON.stringify(fixtureManifest, null, 2)}\n`,
      "vscode-svelte.config.ts": devConfig(port),
      "vite.config.ts": VITE_CONFIG,
      "tsconfig.json": tsconfigOf("a"),
      "bun.lock": "{}\n",
      ...hostFiles,
      ...pageFiles,
      ...assetFiles
    }
  });
  await linkModules(root);
  const installed = await installOnce({
    extensions,
    name: FIXTURE.NAME,
    manifest: fixtureManifest
  });
  return {
    root,
    installed
  };
}

/** Links vscode-svelte and the packages a fixture builds with into its `node_modules`. */
export async function linkModules(root: string) {
  const modules = path.join(root, "node_modules");
  await link({
    from: REPOSITORY,
    to: path.join(modules, "vscode-svelte")
  });
  await Promise.all(
    Object.entries(LINKED).map(([name, example]) =>
      link({
        from: path.join(REPOSITORY, "examples", example, "node_modules", name),
        to: path.join(modules, name)
      })
    )
  );
}

/** The theme extension in `base`, whose product icons use the font of the VS Code in `fontFolder`. */
export async function writeTheme({ base, extensions, font }: { base: string; extensions: string; font: string }) {
  const root = path.join(base, "theme");
  await writeAll({
    root,
    files: {
      "package.json": `${JSON.stringify(themeManifest, null, 2)}\n`,
      ...themeFiles
    }
  });
  await copyFile(font, path.join(root, "themes", "font.ttf"));
  await installOnce({
    extensions,
    name: FIXTURE.THEME_NAME,
    manifest: themeManifest
  });
  return { root };
}

/** VS Code's own icon font, under the folder of its build. */
export async function findFont(folder: string) {
  const found = await readdir(folder, { recursive: true });
  const font = found.find(file => /codicon[^/\\]*\.ttf$/u.test(file));
  if (font === undefined) {
    throw new Error(`no icon font under ${folder}`);
  }

  return path.join(folder, font);
}
