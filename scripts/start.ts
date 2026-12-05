// What `bun run dev <example or extension folder>` needs before `vscode-dev` serves it: it installs the dependencies
// and installs the extension once if VS Code does not have it. `vscode-dev start` runs this and develops the folder once
// it ended, which first points the installed copy at the sources
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import * as z from "zod";

const USAGE = "Usage: bun run dev <example or extension folder> [--extensions-dir <folder>]";
const REPOSITORY = path.resolve(import.meta.dirname, "..");
const CLI = path.join(REPOSITORY, "src", "cli.ts");
const identitySchema = z.object({
  publisher: z.string(),
  name: z.string()
});

interface Step {
  command: string;
  args: string[];
  cwd: string;
}

function run({ command, args, cwd }: Step) {
  // VS Code's and Bun's commands are batch files on Windows, which only the command prompt runs
  const isWindows = process.platform === "win32";
  const { status, error } = spawnSync(
    isWindows ? "cmd.exe" : command,
    isWindows ? ["/d", "/c", command, ...args] : args,
    {
      cwd,
      stdio: "inherit"
    }
  );
  const hasFailed = error !== undefined || status !== 0;
  if (hasFailed) {
    throw new Error(`${command} ${args.join(" ")} failed in ${cwd}`, { cause: error });
  }
}

function isInstalled({ root, extensionsDir }: { root: string; extensionsDir: string }) {
  const manifest = identitySchema.parse(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")));
  const prefix = `${manifest.publisher}.${manifest.name}-`.toLowerCase();
  const folders = existsSync(extensionsDir) ? readdirSync(extensionsDir) : [];
  return folders.some(folder => folder.toLowerCase().startsWith(prefix));
}

/** Packages the extension and installs it once, which VS Code needs before `install` can point it at the sources. */
function installPackage({ root, extensionsDir }: { root: string; extensionsDir: string }) {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-start-"));
  const vsix = path.join(folder, "extension.vsix");
  try {
    run({
      command: "node",
      args: [CLI, "build"],
      cwd: root
    });
    run({
      command: "bunx",
      args: [
        "@vscode/vsce",
        "package",
        "--no-dependencies",
        "--skip-license",
        "--allow-missing-repository",
        "--out",
        vsix
      ],
      cwd: root
    });
    run({
      command: "code",
      args: ["--install-extension", vsix, "--extensions-dir", extensionsDir],
      cwd: root
    });
  } finally {
    rmSync(folder, {
      recursive: true,
      force: true
    });
  }
}

function start() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "extensions-dir": {
        type: "string",
        default: path.join(homedir(), ".vscode", "extensions")
      }
    }
  });
  const [target, ...rest] = positionals;
  const isMisused = target === undefined || rest.length > 0;
  if (isMisused) {
    throw new Error(USAGE);
  }

  const root = path.resolve(target);
  if (!existsSync(path.join(root, "package.json"))) {
    throw new Error(`No extension at ${root}`);
  }

  const extensionsDir = path.resolve(values["extensions-dir"]);
  run({
    command: "bun",
    args: ["install"],
    cwd: REPOSITORY
  });

  const isMissing = !isInstalled({
    root,
    extensionsDir
  });
  if (isMissing) {
    installPackage({
      root,
      extensionsDir
    });
  }
}

try {
  start();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
