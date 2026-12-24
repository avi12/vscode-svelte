import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import * as z from "zod";

import { CONFIG_FILE, devConfigSchema } from "#shared/config.ts";

/**
 * Gives this process what the newest JavaScript has and its Node lacks, for the configuration file to use. Loaded only
 * for one: the scripts are of no use to the rest of the command line.
 */
async function installMissingApis() {
  const { installPolyfills, installTemporal } = await import("#runtime/native/polyfills/polyfills.ts");
  installPolyfills();
  installTemporal();
}

/** The configuration in the extension folder `root`, all defaults when it has no configuration file. */
export async function loadConfig(root: string) {
  const file = path.join(root, CONFIG_FILE);
  if (!existsSync(file)) {
    return devConfigSchema.parse({});
  }

  await installMissingApis();
  const { default: config } = z.object({ default: devConfigSchema }).parse(await import(pathToFileURL(file).href));
  return config;
}
