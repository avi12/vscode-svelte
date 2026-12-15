#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import * as z from "zod";

import { DEFAULT_TESTS_FILE } from "./commands/integration-test/defaults.ts";
import { migrationWarnings, renamedVerb } from "./commands/migration-notes.ts";
import { MANIFEST_FILE } from "./shared/manifest/manifest.ts";
import { ENTRYPOINTS_FOLDER, FRAMEWORK_FOLDER_ENV, NODE_ENV, WEB_BRIDGE_COMMAND } from "./shared/protocol.ts";

const USAGE = [
  "Usage: vscode-svelte <build|dev|install> [--extensions-dir <folder>]",
  "       vscode-svelte init <name>",
  "       vscode-svelte dev --web",
  "       vscode-svelte dev --sandbox [--vscode-version <version>]   (a VS Code of its own, under .vscode-svelte/sandbox/)",
  "       vscode-svelte <dev|install> [--enable-proposed-api]   (consent: list the extension in VS Code's argv.json)",
  `       vscode-svelte test [--tests <file, default ${DEFAULT_TESTS_FILE}>] [--vscode-version <version>]`,
  "                         [--workspace <folder or file>] [--web] [-- <runner arguments>]",
  "       vscode-svelte zip [<vsce package arguments>]",
  "       vscode-svelte check",
  "       vscode-svelte fetch [--target <platform-arch|all>...]   (download prebuilt binaries now; VSCODE_SVELTE_TARGET sets the default)",
  "       vscode-svelte submit [--registry <marketplace|openvsx|both>] [--target <target>...] [<vsce publish arguments>]"
].join("\n");
const ROOT = process.cwd();
const BYTES_PER_KIB = 1024;
const { version: PACKAGE_VERSION } = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")));

/** The options of the command line, all strings. */
const OPTION = {
  ENABLE_PROPOSED_API: "enable-proposed-api",
  EXTENSIONS_DIR: "extensions-dir",
  SANDBOX: "sandbox",
  TESTS: "tests",
  VSCODE_VERSION: "vscode-version",
  WEB: "web",
  WORKSPACE: "workspace"
} as const;
type Option = (typeof OPTION)[keyof typeof OPTION];

/** What a command runs on. */
interface CommandOptions {
  /** The folder of the installed extensions. */
  extensionsDir: string;
  /** The integration tests' entry. */
  tests: string | undefined;
  /** The VS Code version the tests run in. */
  vscodeVersion: string | undefined;
  /** The folder the tests run in. */
  workspace: string | undefined;
  /** Whether `dev` serves a web extension host. */
  isWeb: boolean;
  /** Whether `dev` runs in a VS Code of its own, whose profile is under `.vscode-svelte/sandbox/`. */
  isSandbox: boolean;
  /** Whether the user agreed to list the extension in VS Code's `argv.json`, which a restart reads. */
  isProposedApiConsent: boolean;
  /** The arguments after the command, for a command that passes them on. */
  rest: string[];
}

/** One command of the command line. */
interface Command {
  run: (options: CommandOptions) => unknown;
  /** The options it takes. */
  options: readonly Option[];
  /** Whether it takes arguments of its own. */
  takesArguments?: boolean;
  /** Whether everything after its name goes to it unread, flags included (a `--` is dropped). */
  isPassThrough?: boolean;
  /** Whether it makes the extension folder, so it runs outside one. */
  isOutsideExtension?: boolean;
}

/** What each command runs. */
const COMMANDS = {
  // Each command's modules load when it runs, so the others cost nothing at start
  build: {
    run: build,
    options: [OPTION.EXTENSIONS_DIR]
  },
  dev: {
    run: dev,
    options: [OPTION.EXTENSIONS_DIR, OPTION.WEB, OPTION.ENABLE_PROPOSED_API, OPTION.SANDBOX, OPTION.VSCODE_VERSION]
  },
  // What `dev --web` keeps running; not for the command line
  [WEB_BRIDGE_COMMAND]: {
    run: serveWebBridgeCommand,
    options: []
  },
  install: {
    run: install,
    options: [OPTION.EXTENSIONS_DIR, OPTION.ENABLE_PROPOSED_API]
  },
  test: {
    run: runTestCommand,
    options: [OPTION.TESTS, OPTION.VSCODE_VERSION, OPTION.WEB, OPTION.WORKSPACE],
    takesArguments: true
  },
  check: {
    run: checkCommand,
    options: [],
    takesArguments: false
  },
  zip: {
    run: packageCommand,
    options: [],
    takesArguments: true,
    isPassThrough: true
  },
  submit: {
    run: publish,
    options: [],
    takesArguments: true,
    isPassThrough: true
  },
  // Downloads this machine's prebuilt binaries now, which the first command that needs one does otherwise
  fetch: {
    run: fetchBinaries,
    options: [],
    takesArguments: true,
    isPassThrough: true,
    isOutsideExtension: true
  },
  init: {
    run: create,
    options: [],
    takesArguments: true,
    isOutsideExtension: true
  }
} satisfies Record<string, Command>;
type CommandName = keyof typeof COMMANDS;

async function build() {
  const [builder, hostBundle, configLoader, sideEntries] = await Promise.all([
    import("./commands/build/build.ts"),
    import("./commands/build/host-bundle.ts"),
    import("./commands/load-config.ts"),
    import("./shared/side-entries.ts")
  ]);
  const config = await configLoader.loadConfig(ROOT);
  const { host, pages, side, shipped, warnings } = await builder.buildExtension({
    root: ROOT,
    config
  });
  for (const warning of [...warnings, ...migrationWarnings(ROOT)]) {
    console.warn(`Warning: ${warning}`);
  }

  for (const { kind, file, bytes } of side) {
    console.log(`${kind}: ${path.relative(ROOT, file)} (${(bytes / BYTES_PER_KIB).toFixed(1)} KiB)`);
  }

  for (const { target, file, bytes } of host.bundles) {
    console.log(
      `${target === hostBundle.HostTarget.NODE ? "Host" : `Host (${target})`}: ${path.relative(ROOT, file)} (${(bytes / BYTES_PER_KIB).toFixed(1)} KiB)`
    );
  }

  for (const { folder, names } of shipped) {
    console.log(`Shipped: ${names.join(", ")} in ${path.relative(ROOT, folder)}`);
  }

  if (pages !== undefined) {
    console.log(`Pages: ${pages.pages.join(", ")} in ${path.relative(ROOT, pages.folder)}`);
  }

  // The plugins, which only `package` and `publish` put into a VSIX
  return side.filter(({ kind }) => kind === sideEntries.SideKind.TYPESCRIPT_PLUGIN).map(({ file }) => file);
}

/** Checks that the manifest names what the entrypoints declare. */
async function checkCommand() {
  await handOver(["check", "manifest", "--entrypoints", ENTRYPOINTS_FOLDER]);
}

/** Hands over to `vscode-dev`, which runs `args` in the extension folder, and waits for it. */
async function handOver(args: string[]) {
  const [copier, binaries] = await Promise.all([
    import("./runtime/native/runnable-copy.ts"),
    import("./shared/native/native-binary.ts")
  ]);
  const program = copier.runnableCopy({ binary: binaries.ensureServerBinary({ name: binaries.Binary.DEV }) });
  const server = spawn(program, args, {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      [NODE_ENV]: process.execPath,
      [FRAMEWORK_FOLDER_ENV]: fileURLToPath(new URL("../", import.meta.url))
    }
  });
  server.on("error", error => {
    console.error(error.message);
    process.exitCode = 1;
  });
  server.on("exit", code => {
    process.exitCode = code ?? 1;
  });
}

/** The dev loop. A package script can name `vscode-dev` itself, which keeps no Node process alive. */
async function dev({ extensionsDir, isWeb, isSandbox, isProposedApiConsent, vscodeVersion }: CommandOptions) {
  const { refreshServerBinaries } = await import("./shared/native/native-binary.ts");
  refreshServerBinaries();
  const sandbox = isSandbox
    ? await (
        await import("./commands/sandbox/sandbox.ts")
      ).startSandbox({
        root: ROOT,
        version: vscodeVersion
      })
    : undefined;
  try {
    await handOver([
      `--${OPTION.EXTENSIONS_DIR}`,
      sandbox?.extensionsDir ?? extensionsDir,
      ...(isWeb ? [`--${OPTION.WEB}`] : []),
      ...(isProposedApiConsent ? [`--${OPTION.ENABLE_PROPOSED_API}`] : [])
    ]);
  } finally {
    sandbox?.stop();
  }
}

/** Fetches the prebuilt binaries ahead of time, for a CI cache or an offline machine. */
async function fetchBinaries({ rest }: CommandOptions) {
  const { isRelease, runInstaller } = await import("./shared/native/package-binaries.ts");
  if (!isRelease()) {
    console.log("This is a checkout: it builds its binaries with Cargo");
    return;
  }

  process.exitCode = runInstaller({ args: rest }) ? 0 : 1;
}

/** Points the installed copy at the sources once, which `vscode-dev` does in Rust. */
async function install({ extensionsDir, isProposedApiConsent }: CommandOptions) {
  await handOver([
    "install",
    `--${OPTION.EXTENSIONS_DIR}`,
    extensionsDir,
    ...(isProposedApiConsent ? [`--${OPTION.ENABLE_PROPOSED_API}`] : [])
  ]);
}

/** Runs the integration tests against a fresh build. */
async function runTestCommand({ tests, vscodeVersion, workspace, isWeb, rest }: CommandOptions) {
  const { runIntegrationTests } = await import("./commands/integration-test/command.ts");
  process.exitCode = await runIntegrationTests({
    root: ROOT,
    tests,
    version: vscodeVersion,
    workspace,
    isWeb,
    args: rest,
    build
  });
}

/** What `dev --web` keeps running. */
async function serveWebBridgeCommand() {
  const { serveWebBridge } = await import("./commands/web-dev/run.ts");
  return serveWebBridge();
}

/** Builds, then packages with `vsce`. */
async function packageCommand({ rest }: CommandOptions) {
  const { packageExtension } = await import("./commands/publish/command.ts");
  process.exitCode = await packageExtension({
    root: ROOT,
    vsceArguments: rest,
    build
  });
}

/** Builds, then publishes with `vsce` and, by `--registry`, `ovsx`. */
async function publish({ rest }: CommandOptions) {
  const { publishExtension } = await import("./commands/publish/command.ts");
  process.exitCode = await publishExtension({
    root: ROOT,
    vsceArguments: rest,
    build
  });
}

/** Makes the extension folder `<name>` in the current folder, which `vscode-dev` does in Rust. */
async function create({ rest }: CommandOptions) {
  const [name, ...extra] = rest;
  const isMisused = name === undefined || extra.length > 0;
  if (isMisused) {
    console.error("Usage: vscode-svelte init <name>");
    process.exitCode = 1;
    return;
  }

  await handOver(["create", name, "--version", PACKAGE_VERSION]);
}

function isCommand(name: string | undefined): name is CommandName {
  return name !== undefined && Object.hasOwn(COMMANDS, name);
}

/** A verb of an earlier version still runs, as the verb that replaced it, with a warning. */
function renameOldVerb() {
  const [verb] = process.argv.slice(2);
  const renamed = verb === undefined ? undefined : renamedVerb(verb);
  if (renamed === undefined) {
    return;
  }

  console.warn(`Warning: vscode-svelte ${verb} is now vscode-svelte ${renamed}`);
  process.argv[2] = renamed;
}

function parseArguments() {
  const [name, ...given] = process.argv.slice(2);
  if (isCommand(name) && "isPassThrough" in COMMANDS[name]) {
    const separator = given.indexOf("--");
    const rest = separator === -1 ? given : given.filter((_, index) => index !== separator);
    return {
      values: {},
      positionals: [name, ...rest]
    };
  }

  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        [OPTION.EXTENSIONS_DIR]: {
          type: "string"
        },
        [OPTION.TESTS]: {
          type: "string"
        },
        [OPTION.VSCODE_VERSION]: {
          type: "string"
        },
        [OPTION.WORKSPACE]: {
          type: "string"
        },
        [OPTION.WEB]: {
          type: "boolean"
        },
        [OPTION.SANDBOX]: {
          type: "boolean"
        },
        [OPTION.ENABLE_PROPOSED_API]: {
          type: "boolean"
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
  renameOldVerb();
  const parsed = parseArguments();
  if (parsed === undefined) {
    return undefined;
  }

  const [name, ...rest] = parsed.positionals;
  if (!isCommand(name)) {
    return undefined;
  }

  const command: Command = COMMANDS[name];
  const { values } = parsed;
  const isForeignOption = Object.values(OPTION).some(
    option => values[option] !== undefined && !command.options.includes(option)
  );
  const hasExtraArguments = rest.length > 0 && !command.takesArguments;
  if (isForeignOption || hasExtraArguments) {
    return undefined;
  }

  return {
    run: command.run,
    isOutsideExtension: command.isOutsideExtension ?? false,
    options: {
      extensionsDir: path.resolve(values[OPTION.EXTENSIONS_DIR] ?? path.join(homedir(), ".vscode", "extensions")),
      tests: values[OPTION.TESTS],
      workspace: values[OPTION.WORKSPACE],
      vscodeVersion: values[OPTION.VSCODE_VERSION],
      isWeb: values[OPTION.WEB] ?? false,
      isSandbox: values[OPTION.SANDBOX] ?? false,
      isProposedApiConsent: values[OPTION.ENABLE_PROPOSED_API] ?? false,
      rest
    }
  };
}

async function main() {
  // Parsed before the config is imported, so a call without a command works outside an extension folder
  const command = parseCommand();
  if (command === undefined) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const isMissingExtension = !command.isOutsideExtension && !existsSync(path.join(ROOT, MANIFEST_FILE));
  if (isMissingExtension) {
    console.error(`No ${MANIFEST_FILE} in ${ROOT}; run it in the extension folder`);
    process.exitCode = 1;
    return;
  }

  await command.run(command.options);
}

await main();
