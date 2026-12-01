import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import * as zod from "zod";

import type * as viteRunner from "#runtime/host/vite-runner.cjs";
import { hostConfigFile, pagesOrigin } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { COMMON_JS_EXTENSION, mainSchema, MANIFEST_FILE, readManifest } from "#shared/manifest.ts";
import { HOST_VITE_FOLDER } from "#shared/own-vite.ts";
import {
  DEV_ORIGIN_GLOBAL,
  ENTRYPOINTS_FOLDER,
  HOST_SWAP_MESSAGE,
  PAGE_ENTRY,
  PAGE_RELOAD_MARKER,
  RUNTIME_FOLDER
} from "#shared/protocol.ts";

/** The loader runtime this package ships, copied whole into the installed extension. */
const RUNTIME_SOURCE = fileURLToPath(new URL("../runtime/", import.meta.url));
/** The runtime module the installed entry requires. */
const LOADER_FILE = "loader.cjs";
/** The loader module's export that takes the loader's options and returns the extension's exports. */
const LOADER_EXPORT = "createLoader";
/** VS Code's undocumented flag on a contributed theme that reloads the theme whenever its file changes. */
const WATCH_FLAG = "_watch";
/** VS Code's list of the installed extensions, in their folder, whose change time dates its cache of manifests. */
const EXTENSIONS_LIST_FILE = "extensions.json";

/** A contributed theme file; the entry's other keys are kept as they are. */
const themeListSchema = zod.array(zod.looseObject({ path: zod.string() })).optional();
/** The contributions whose theme files VS Code can watch. */
const contributesSchema = zod.looseObject({
  themes: themeListSchema,
  iconThemes: themeListSchema,
  productIconThemes: themeListSchema
});
const THEME_CONTRIBUTIONS = contributesSchema.keyof().options;

const sourceManifestSchema = zod.object({
  publisher: zod.string(),
  name: zod.string(),
  version: zod.string(),
  main: mainSchema
});
type SourceManifest = zod.infer<typeof sourceManifestSchema>;

/** The key of what VS Code adds to an installed manifest. */
const METADATA_KEY = "__metadata";

/** The installed manifest, of which the version and what VS Code added are kept. */
const installedManifestSchema = zod.looseObject({ version: zod.string() });

/** What {@link installLoader} works on. */
export interface InstallOptions extends ConfiguredExtension {
  /** The folder of the installed extensions. */
  extensionsDir: string;
}

/** What {@link installLoader} changed. */
interface InstallResult {
  /** The installed copy of the extension. */
  folder: string;
  /** The loader's entry file in it. */
  entry: string;
  /** How many contributed themes VS Code now watches in the extension folder. */
  watchedThemes: number;
  /** Whether the manifest or a file it contributes differs from before, which a window reload reads. */
  isManifestChanged: boolean;
  /** Whether the loader or its options differ from before, which an extension host restart runs. */
  isLoaderChanged: boolean;
}

/**
 * Replaces the entry (the manifest's `main`) of the installed copy of the extension in `root` with the loader,
 * which runs the host modules from `root` and swaps each one on edit, brings the installed manifest and the files it
 * contributes up to date with `root`, and points its contributed themes at their source files, which VS Code then
 * watches. Safe to repeat: the manifest and its files are written only where they differ.
 */
export function installLoader({ root, extensionsDir, config }: InstallOptions) {
  const manifest = readManifest({
    folder: root,
    schema: sourceManifestSchema
  });
  const folder = findInstalled({
    manifest,
    extensionsDir
  });
  const entry = path.join(folder, manifest.main);
  const runtime = path.join(path.dirname(entry), RUNTIME_FOLDER);
  const loaderBefore = snapshot([entry, runtime]);
  copyRuntime(runtime);
  mkdirSync(path.dirname(entry), { recursive: true });
  writeFileSync(
    entry,
    `module.exports = require("./${RUNTIME_FOLDER}/${LOADER_FILE}").${LOADER_EXPORT}(${JSON.stringify(
      loaderOptions({
        root,
        config
      })
    )});\n`
  );
  const { watchedThemes, isChanged } = syncManifest({
    folder,
    root
  });
  const isAnyFileChanged = syncContributedFiles({
    folder,
    root
  });
  const isManifestChanged = isChanged || isAnyFileChanged;
  if (isManifestChanged) {
    expireManifestCache(extensionsDir);
  }

  return {
    folder,
    entry,
    watchedThemes,
    isManifestChanged,
    isLoaderChanged: loaderBefore !== snapshot([entry, runtime])
  } satisfies InstallResult;
}

/** The names and contents of the files at and under `paths`, to compare. */
function snapshot(paths: string[]) {
  return paths
    .flatMap(file => filesAt(file))
    .map(file => `${file}\n${readFileSync(file, "base64")}`)
    .join("\n");
}

/** `file` itself, or every file under it. */
function filesAt(file: string) {
  if (!existsSync(file)) {
    return [];
  }

  if (!statSync(file).isDirectory()) {
    return [file];
  }

  return readdirSync(file, {
    recursive: true,
    encoding: "utf8"
  })
    .sort()
    .map(name => path.join(file, name))
    .filter(child => statSync(child).isFile());
}

/**
 * Makes the next window reload read the changed manifest: VS Code otherwise starts from its cached copy, and only a
 * second reload would watch the themes.
 */
function expireManifestCache(extensionsDir: string) {
  const list = path.join(extensionsDir, EXTENSIONS_LIST_FILE);
  if (!existsSync(list)) {
    return;
  }

  const now = new Date();
  utimesSync(list, now, now);
}

/** Where {@link findInstalled} looks. */
interface InstalledSearch {
  /** The extension's manifest, which names its installed folder. */
  manifest: SourceManifest;
  /** The folder of the installed extensions. */
  extensionsDir: string;
}

function findInstalled({ manifest: { publisher, name, version }, extensionsDir }: InstalledSearch) {
  const id = `${publisher}.${name}-${version}`.toLowerCase();
  const folders = existsSync(extensionsDir) ? readdirSync(extensionsDir) : [];
  // After a version change in the sources, the one installed version still is the extension's
  const versions = folders.filter(entry =>
    isVersionOf({
      entry,
      extension: `${publisher}.${name}`
    })
  );
  const folder = folders.find(entry => entry.toLowerCase() === id) ?? (versions.length === 1 ? versions[0] : undefined);
  if (folder === undefined) {
    throw new Error(`Install the packaged extension once first; ${id} is not in ${extensionsDir}`);
  }

  return path.join(extensionsDir, folder);
}

/** Whether the installed folder `entry` holds some version of `extension`. */
function isVersionOf({ entry, extension }: { entry: string; extension: string }) {
  const prefix = `${extension}-`.toLowerCase();
  return entry.toLowerCase().startsWith(prefix) && /^\d+\./.test(entry.slice(prefix.length));
}

/** Replaces the runtime folder whole, so a runtime file renamed since the last install does not linger. */
function copyRuntime(runtime: string) {
  rmSync(runtime, {
    recursive: true,
    force: true
  });
  cpSync(RUNTIME_SOURCE, runtime, {
    recursive: true,
    // The folders and the modules, not the tests and their helpers beside them
    filter: source => statSync(source).isDirectory() || source.endsWith(COMMON_JS_EXTENSION)
  });
}

function loaderOptions({ root, config }: ConfiguredExtension) {
  return {
    root,
    viteFolder: HOST_VITE_FOLDER,
    entrypointsFolder: ENTRYPOINTS_FOLDER,
    pageEntry: PAGE_ENTRY,
    configFile: hostConfigFile({
      root,
      config
    }),
    rootAlias: config.rootAlias,
    swapMessage: HOST_SWAP_MESSAGE,
    reloadMarker: PAGE_RELOAD_MARKER,
    originGlobal: DEV_ORIGIN_GLOBAL,
    // Set even with no page yet, so one added later is served without installing again
    origin: pagesOrigin(config)
  } satisfies viteRunner.LoaderOptions;
}

/** An installed copy and the extension folder it follows. */
interface Copies {
  /** The installed copy of the extension. */
  folder: string;
  /** The extension folder. */
  root: string;
}

/**
 * Writes the manifest of `root` into the installed copy, keeping what VS Code added and the installed version, with
 * each theme pointed at its source file and flagged to be watched, since VS Code only watches a theme with the flag; a
 * path outside the installed folder only logs a warning.
 */
function syncManifest({ folder, root }: Copies) {
  const file = path.join(folder, MANIFEST_FILE);
  const installed = installedManifestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const source = readManifest({
    folder: root,
    schema: zod.looseObject({ contributes: contributesSchema.optional() })
  });
  const contributes = { ...source.contributes };
  let watchedThemes = 0;
  for (const kind of THEME_CONTRIBUTIONS) {
    const entries = contributes[kind];
    if (entries === undefined) {
      continue;
    }

    contributes[kind] = entries.map(theme => ({
      ...theme,
      path: themePath({
        folder,
        file: path.resolve(root, theme.path)
      }),
      [WATCH_FLAG]: true
    }));
    watchedThemes += entries.length;
  }

  const next: Record<string, unknown> = {
    ...source,
    version: installed.version,
    ...(source.contributes === undefined ? {} : { contributes }),
    ...(METADATA_KEY in installed ? { [METADATA_KEY]: installed[METADATA_KEY] } : {})
  };
  if (!isDeepStrictEqual(installed, next)) {
    writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  }

  return {
    watchedThemes,
    isChanged: !isDeepStrictEqual(readByVsCode(installed), readByVsCode(next))
  };
}

/** The manifest without the keys only the package manager reads, whose change needs no reload. */
function readByVsCode(manifest: Record<string, unknown>) {
  const { dependencies, devDependencies, peerDependencies, scripts, ...rest } = manifest;
  return rest;
}

/**
 * Copies the files the manifest contributes, such as icons, grammars and snippets, where they differ from the
 * installed ones; returns whether any did. Themes are watched where they are instead.
 */
function syncContributedFiles({ folder, root }: Copies) {
  const manifest = readManifest({
    folder: root,
    schema: zod.looseObject({
      icon: zod.string().optional(),
      contributes: zod.record(zod.string(), zod.unknown()).optional()
    })
  });
  const themes = new Set<string>(THEME_CONTRIBUTIONS);
  const contributed = Object.entries(manifest.contributes ?? {}).filter(([kind]) => !themes.has(kind));
  let isChanged = false;
  for (const value of stringsIn([manifest.icon, ...contributed.map(([, contribution]) => contribution)])) {
    const relative = path.normalize(value);
    const source = path.resolve(root, relative);
    const isInside = source.startsWith(`${path.resolve(root)}${path.sep}`);
    const isFile = isInside && existsSync(source) && statSync(source).isFile();
    if (!isFile) {
      continue;
    }

    const target = path.resolve(folder, relative);
    if (existsSync(target) && readFileSync(target).equals(readFileSync(source))) {
      continue;
    }

    mkdirSync(path.dirname(target), { recursive: true });
    cpSync(source, target);
    isChanged = true;
  }
  return isChanged;
}

/** Every string anywhere in `value`. */
function stringsIn(value: unknown) {
  const strings: string[] = [];
  const pending = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (typeof next === "string") {
      strings.push(next);
      continue;
    }

    if (typeof next === "object" && next !== null) {
      pending.push(...Object.values(next));
    }
  }
  return strings;
}

/**
 * The path from the installed folder to `file`, as the manifest takes it: VS Code appends a theme's path to the
 * folder's URI, even an absolute one. In URI paths a drive is a folder under the root, so another drive is reached too.
 */
function themePath({ folder, file }: { folder: string; file: string }) {
  return path.posix.relative(toUriPath(folder), toUriPath(file));
}

/** `file` as the path of its `file:` URI, unencoded: `/C:/a/b` on Windows. */
function toUriPath(file: string) {
  return path.posix.join("/", ...path.resolve(file).split(path.sep));
}
