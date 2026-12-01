#!/usr/bin/env node
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import * as zod from "zod";

import { buildExtension } from "./commands/build.ts";
import { develop } from "./commands/dev.ts";
import { installLoader } from "./commands/install.ts";
import { CONFIG_FILE, devConfigSchema } from "./shared/config.ts";
import type { DevConfig } from "./shared/config.ts";
import { MANIFEST_FILE } from "./shared/manifest.ts";

const USAGE = "Usage: vscode-svelte <build|dev|install [--extensions-dir <folder>]>";
const ROOT = process.cwd();
const BYTES_PER_KIB = 1024;

/** What a command runs on. */
interface CommandOptions {
  config: DevConfig;
  /** The folder of the installed extensions. */
  extensionsDir: string;
}

/** What each command runs. */
const COMMANDS = {
  build,
  dev,
  install
} satisfies Record<string, (options: CommandOptions) => unknown>;
type CommandName = keyof typeof COMMANDS;

async function build({ config }: CommandOptions) {
  const { host, pages } = await buildExtension({
    root: ROOT,
    config
  });
  console.log(`Host: ${path.relative(ROOT, host.file)} (${(host.bytes / BYTES_PER_KIB).toFixed(1)} KiB)`);

  if (pages !== undefined) {
    console.log(`Pages: ${pages.pages.join(", ")} in ${path.relative(ROOT, pages.folder)}`);
  }
}

function dev({ extensionsDir }: CommandOptions) {
  return develop({
    root: ROOT,
    extensionsDir,
    loadConfig
  });
}

function install({ config, extensionsDir }: CommandOptions) {
  const { folder, watchedThemes } = installLoader({
    root: ROOT,
    extensionsDir,
    config
  });
  const themes = watchedThemes === 0 ? "" : `, which also starts watching its ${watchedThemes} theme file(s)`;
  console.log(
    `${folder} now runs the extension from ${ROOT}. Reload the window once${themes}. Run \`vscode-svelte dev\` while you edit.`
  );
}

function isCommand(name: string | undefined): name is CommandName {
  return name !== undefined && Object.hasOwn(COMMANDS, name);
}

function parseArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        "extensions-dir": {
          type: "string",
          default: path.join(homedir(), ".vscode", "extensions")
        }
      }
    });
  } catch {
    // An unknown option gets the usage, like an unknown command
    return undefined;
  }
}

/** The command to run, or `undefined` for a call that only gets the usage. */
function parseCommand() {
  const parsed = parseArguments();
  if (parsed === undefined) {
    return undefined;
  }

  const [name, ...rest] = parsed.positionals;
  const isKnownCommand = isCommand(name);
  const hasExtraArguments = rest.length > 0;
  if (!isKnownCommand || hasExtraArguments) {
    return undefined;
  }

  return {
    name,
    extensionsDir: path.resolve(parsed.values["extensions-dir"])
  };
}

/** The configuration in the extension folder, all defaults when it has no configuration file. */
async function loadConfig() {
  const file = path.join(ROOT, CONFIG_FILE);
  if (!existsSync(file)) {
    return devConfigSchema.parse({});
  }

  // Past Node's module cache, so `dev` reads a changed file
  const url = `${pathToFileURL(file).href}?changed=${statSync(file).mtimeMs}`;
  const { config } = zod.object({ config: devConfigSchema }).parse(await import(url));
  return config;
}

async function main() {
  // Parsed before the config is imported, so a call without a command works outside an extension folder
  const command = parseCommand();
  if (command === undefined) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  if (!existsSync(path.join(ROOT, MANIFEST_FILE))) {
    console.error(`No ${MANIFEST_FILE} in ${ROOT}; run it in the extension folder`);
    process.exitCode = 1;
    return;
  }

  await COMMANDS[command.name]({
    config: await loadConfig(),
    extensionsDir: command.extensionsDir
  });
}

await main();
