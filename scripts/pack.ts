// `bun run pack`: a dry run of the npm tarball that proves it holds what a published install needs, and nothing that
// would run at install time or ship test code
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { platformPackageName, PLATFORMS } from "#shared/native/platforms.ts";
import { FRAMEWORK_FOLDER_ENV } from "#shared/protocol.ts";

const REPOSITORY = path.resolve(import.meta.dirname, "..");
// A package that needs these at install time fetches or builds something, which this one never does
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
const REQUIRED = [
  "src/launch.mjs",
  "src/typescript-hook.mjs",
  "src/cli.ts",
  "src/runtime/loader.cjs",
  "src/runtime/native/plugins/sidecar.cjs",
  "src/entrypoint/typescript-plugin.ts",
  "src/shared/native/native-binary.ts",
  // The API tables are committed output: a consumer never needs the generator, cargo or @types/vscode
  "src/shared/api/api.ts",
  "src/shared/api/decisions.json",
  "src/shared/api/tables.generated.ts",
  "src/shared/api/types.generated.ts",
  "src/commands/create/template/package.json.tpl"
];
const FORBIDDEN = [/\.test\.[cm]?[jt]s$/u, /^src\/testing\//u, /\.exe$/u];
const RUNTIME = "src/runtime";
const RUNTIME_MODULE = /^(?!.*\.(?:d|test)\.ts$).*\.ts$/u;
const manifestSchema = z.object({
  scripts: z.record(z.string(), z.string()).default({}),
  bin: z.record(z.string(), z.string()),
  optionalDependencies: z.record(z.string(), z.string()).default({}),
  exports: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())]))
});
const PACKED_LINE = /^packed \S+ (.+)$/u;

// `vscode-dev compile runtime`: the runtime's `.ts` modules next to the `.cjs` files Node can require under `node_modules`
function compileRuntime(...flags: string[]) {
  const { status, stderr } = spawnSync(
    ensureServerBinary({
      name: Binary.DEV
    }),
    ["compile", "runtime", ...flags],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: {
        ...process.env,
        [FRAMEWORK_FOLDER_ENV]: REPOSITORY
      }
    }
  );
  if (status !== 0) {
    throw new Error(`vscode-dev compile runtime failed: ${stderr}`);
  }
}

// Every runtime module written in TypeScript, by its path from the package root
function runtimeSources() {
  const folder = path.join(REPOSITORY, RUNTIME);

  return readdirSync(folder, {
    recursive: true,
    encoding: "utf8"
  })
    .filter(name => RUNTIME_MODULE.test(name))
    .map(name => `${RUNTIME}/${name.replaceAll("\\", "/")}`);
}

function packedFiles() {
  const { stdout, status, stderr } = spawnSync("bun", ["pm", "pack", "--dry-run", "--ignore-scripts"], {
    cwd: REPOSITORY,
    encoding: "utf8",
    env: {
      ...process.env,
      NO_COLOR: "1",
      FORCE_COLOR: "0"
    }
  });
  if (status !== 0) {
    throw new Error(`bun pm pack failed: ${stderr}`);
  }

  return stdout.split(/\r?\n/u).flatMap(line => PACKED_LINE.exec(line)?.[1] ?? []);
}

function problems(files: readonly string[]) {
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(REPOSITORY, "package.json"), "utf8")));
  const found: string[] = [];
  for (const file of REQUIRED.filter(required => !files.includes(required))) {
    found.push(`missing from the tarball: ${file}`);
  }

  for (const source of runtimeSources().filter(name => !files.includes(name.replace(/\.ts$/u, ".cjs")))) {
    found.push(`missing from the tarball: the compiled ${source.replace(/\.ts$/u, ".cjs")}`);
  }

  for (const file of files.filter(name => FORBIDDEN.some(pattern => pattern.test(name)))) {
    found.push(`must not ship: ${file}`);
  }

  for (const script of INSTALL_SCRIPTS.filter(name => manifest.scripts[name] !== undefined)) {
    found.push(`runs ${script} at install: binaries are resolved from optional packages, never fetched`);
  }

  for (const target of Object.values(manifest.bin).filter(name => !files.includes(name.replace(/^\.\//u, "")))) {
    found.push(`bin points at ${target}, which the tarball lacks`);
  }

  // Every subpath a consumer imports (`vscode-svelte/chrome`, `/vscode`, `/web/parity`, ...) must be in the tarball
  const targets = Object.values(manifest.exports).flatMap(value =>
    typeof value === "string" ? [value] : Object.values(value)
  );
  for (const target of targets.filter(name => !files.includes(name.replace(/^\.\//u, "")))) {
    found.push(`an export points at ${target}, which the tarball lacks`);
  }

  for (const platform of PLATFORMS) {
    const name = platformPackageName(platform);
    if (manifest.optionalDependencies[name] === undefined) {
      found.push(`no optional dependency ${name}`);
    }
  }

  return found;
}

compileRuntime();
let files: string[];
try {
  files = packedFiles();
} finally {
  compileRuntime("--clean");
}

const found = problems(files);
if (found.length > 0) {
  console.error(found.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`The tarball holds ${files.length} files, the runtime and the TypeScript plugin sidecar among them`);
}
