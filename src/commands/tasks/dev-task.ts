// What of the dev loop needs JavaScript, run by `vscode-dev` in a process that ends with the answer: reading the TS
// configuration, working out the loader the installed copy starts and saying how the pages'
// server runs. `vscode-dev` installs the loader itself. A fresh process reads every module anew, so an edit of the
// configuration's imports, or of these commands, applies to the next run
import { writeFileSync } from "node:fs";
import path from "node:path";
import { text } from "node:stream/consumers";

import * as z from "zod";

import { syncDeclarations } from "#commands/build/declared/declarations.ts";
import { loadConfig } from "#commands/load-config.ts";
import { pagesCommand } from "#commands/pages/command.ts";
import type { Answer } from "#commands/tasks/answer.ts";
import { loaderFor } from "#commands/tasks/loader-options.ts";
import { syncManifestTranslations } from "#i18n/catalog.ts";
import {
  ACTIVE_FILE,
  ASSETS_FILE,
  BUNDLES_FILE,
  HOT_FOLDER,
  LIST_FILE,
  PLAN_FILE,
  PROXY_MODULE,
  REFRESH_SUFFIX,
  SEEDED_FILE
} from "#runtime/companions/files.cjs";
import { ID_COMMANDS } from "#runtime/companions/manifest/documented-ids.cjs";
import { FOLDER_ENTRIES, MODULE_EXTENSIONS } from "#runtime/entrypoints/discover.cjs";
import { CONFIG_FILE, devConfigSchema, hostConfigFile, pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { Binary, serverBinaryPath } from "#shared/native/native-binary.ts";
import {
  ENTRYPOINTS_FOLDER,
  PAGE_ENTRY,
  PUBLIC_FOLDER,
  RUNTIME_FOLDER,
  SIGNAL,
  SIGNAL_FILE
} from "#shared/protocol.ts";

/** What `vscode-dev` asks, on standard input. */
const requestSchema = z.object({
  root: z.string(),
  /** The configuration in use; `null` reads the file as it is now. */
  config: devConfigSchema.nullable(),
  /** Whether to write what the entrypoints declare into the manifest. */
  isDeclarationsWanted: z.boolean(),
  /** Whether to say how the pages' server runs. */
  isPagesWanted: z.boolean(),
  /** What compiles all the pages' sources import. */
  /** Whether to work out the loader the installed copy is brought up to date with. */
  isLoaderWanted: z.boolean(),
  /** Where the answer is written. */
  answerFile: z.string()
});
type Request = z.infer<typeof requestSchema>;

function report(error: unknown) {
  console.error(error instanceof Error ? error.message : error);
}

/** The names and places `vscode-dev` watches by, each from its one definition. */
function settingsOf({ root, config }: ConfiguredExtension) {
  const pagesConfig = pagesConfigFile({
    root,
    config
  });
  const hostConfig = hostConfigFile({
    root,
    config
  });
  return {
    configFile: path.join(root, CONFIG_FILE),
    // The one looked for is followed before it exists, too
    pagesConfigFile: pagesConfig === false ? path.resolve(root, "vite.config.ts") : pagesConfig,
    hostConfigFile: hostConfig === false ? null : hostConfig,
    entrypointsFolder: path.join(root, ENTRYPOINTS_FOLDER),
    pageEntry: PAGE_ENTRY,
    folderEntries: FOLDER_ENTRIES.map(({ fileName }) => fileName),
    moduleExtensions: MODULE_EXTENSIONS,
    publicFolder: path.join(root, PUBLIC_FOLDER),
    runtimeFolder: RUNTIME_FOLDER,
    companionFiles: {
      folder: HOT_FOLDER,
      plan: PLAN_FILE,
      bundles: BUNDLES_FILE,
      assets: ASSETS_FILE,
      list: LIST_FILE,
      seeded: SEEDED_FILE,
      active: ACTIVE_FILE,
      refreshSuffix: REFRESH_SUFFIX,
      proxyModule: PROXY_MODULE,
      idCommands: ID_COMMANDS
    },
    isLazyActivation: config.lazyActivation,
    signalFile: SIGNAL_FILE,
    reconfigureSignal: SIGNAL.RECONFIGURE,
    replaceSignal: SIGNAL.REPLACE,
    servers: {
      host: {
        name: Binary.HOST,
        file: serverBinaryPath({ name: Binary.HOST })
      },
      pages: {
        name: Binary.PAGES,
        file: serverBinaryPath({ name: Binary.PAGES })
      },
      relay: {
        name: Binary.RELAY,
        file: serverBinaryPath({ name: Binary.RELAY })
      }
    }
  };
}

/** The loader; none when it cannot be worked out, which is reported. */
async function loaderOf({ root, config }: ConfiguredExtension) {
  try {
    return await loaderFor({
      root,
      config
    });
  } catch (error) {
    // Such as a refused setting; the next change tries again
    report(error);
    return null;
  }
}

/** The files the manifest's declarations were read from; none after a failure, which is reported. */
async function declarationsOf(extension: ConfiguredExtension) {
  try {
    const { inputs, skipped } = await syncDeclarations(extension);
    if (skipped !== undefined) {
      console.warn(skipped);
    }

    return { inputs };
  } catch (error) {
    // Such as an import that resolves to nothing; the manifest stays and the next change tries again
    report(error);
    return { inputs: null };
  }
}

/** Writes `package.nls*.json` from the catalogs, as the build does, before the install copies them. */
function translate(root: string) {
  try {
    syncManifestTranslations(root);
  } catch (error) {
    // Such as a catalog saved half typed; the next change tries again
    report(error);
  }
}

async function answer(request: Request) {
  const { root, config: kept, isDeclarationsWanted, isPagesWanted, isLoaderWanted } = request;
  const config = kept ?? (await loadConfig(root));
  // Before the loader and the install, which read the manifest
  const declarations = isDeclarationsWanted
    ? await declarationsOf({
        root,
        config
      })
    : null;

  // After the declarations, which may add `__MSG_key__` texts
  const isManifestRead = isDeclarationsWanted || isLoaderWanted;
  if (isManifestRead) {
    translate(root);
  }

  let pages: { command: Awaited<ReturnType<typeof pagesCommand>> } | null = null;
  if (isPagesWanted) {
    try {
      pages = {
        command: await pagesCommand({
          root,
          config
        })
      };
    } catch (error) {
      report(error);
    }
  }

  return {
    config,
    declarations,
    settings: settingsOf({
      root,
      config
    }),
    pages,
    loader: isLoaderWanted
      ? await loaderOf({
          root,
          config
        })
      : null
  } satisfies Answer;
}

const request = requestSchema.parse(JSON.parse(await text(process.stdin)));
try {
  writeFileSync(request.answerFile, JSON.stringify(await answer(request)));
} catch (error) {
  report(error);
  process.exitCode = 1;
}
// An entrypoint evaluated for its declarations may have left a timer or a socket running
process.exit();
