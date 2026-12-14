import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import * as z from "zod";

import { CONFIG_FILE, devConfigSchema } from "#shared/config.ts";

/** The configuration in the extension folder `root`, all defaults when it has no configuration file. */
export async function loadConfig(root: string) {
  const file = path.join(root, CONFIG_FILE);
  if (!existsSync(file)) {
    return devConfigSchema.parse({});
  }

  const { default: config } = z.object({ default: devConfigSchema }).parse(await import(pathToFileURL(file).href));
  return config;
}
