// Dependencies that ship as files, a native addon and a `.wasm` read from beside its module: while developing, and
// built, packaged with `vsce` and installed as a user would
import { execFile } from "node:child_process";
import { cp, mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { Case, Context } from "#matrix/cases/context.ts";
import { FIXTURE } from "#matrix/fixtures/ids.ts";

const run = promisify(execFile);
const REPOSITORY = path.resolve(import.meta.dirname, "..", "..", "..", "..");
/** Where Bun keeps the installed packages of this repository. */
const STORE = path.join(REPOSITORY, "node_modules", ".bun");
/** A native addon of a few kilobytes, and a package that reads its `.wasm` by `__dirname`. */
const BINARY_PACKAGES = [
  {
    name: "napi-windows-process-start-time",
    version: "0.1.0"
  },
  {
    name: "source-map",
    version: "0.7.6"
  }
] as const;
const ENTRY_FILE = "entrypoints/binaries.ts";
const DEV_COMMAND = "hot.binaries";
const BUILT = {
  NAME: "hot-binaries",
  ID: `${FIXTURE.PUBLISHER}.hot-binaries`,
  COMMAND: "hotBinaries.read",
  TARGET: "win32-x64"
} as const;
const EXPECTED = "native true; wasm a.ts";

/** Calls the addon and the WebAssembly module, and says what each answered. */
function entrySource(command: string) {
  return `import { getProcessStartTime } from "napi-windows-process-start-time";
import { SourceMapConsumer } from "source-map";
import { defineCommand } from "vscode-svelte/entrypoints";

const MAP = { version: 3, sources: ["a.ts"], names: [], mappings: "AAAA" };

export default defineCommand({
  command: "${command}",
  callback: async () => {
    const started = getProcessStartTime(process.pid);
    const source = await SourceMapConsumer.with(MAP, null, consumer =>
      consumer.originalPositionFor({ line: 1, column: 0 }).source
    );
    return \`native \${started?.startsWith("win32:")}; wasm \${source}\`;
  }
});
`;
}

/** Copies the packages into the `node_modules` of `root`, as an install would put them. */
async function installPackages(root: string) {
  await Promise.all(
    BINARY_PACKAGES.map(({ name, version }) =>
      cp(path.join(STORE, `${name}@${version}`, "node_modules", name), path.join(root, "node_modules", name), {
        recursive: true
      })
    )
  );
}

/** A tiny extension beside the fixture, built and packaged for one platform; answers its VSIX. */
async function packaged(context: Context) {
  const root = path.join(path.dirname(context.fixture.root), BUILT.NAME);
  await mkdir(path.join(root, "node_modules"), { recursive: true });
  await symlink(REPOSITORY, path.join(root, "node_modules", "vscode-svelte"), "junction");
  await installPackages(root);
  const manifest = {
    publisher: FIXTURE.PUBLISHER,
    name: BUILT.NAME,
    version: FIXTURE.VERSION,
    license: "MIT",
    type: "module",
    activationEvents: [`onCommand:${BUILT.COMMAND}`],
    main: "./out/extension.cjs",
    engines: {
      vscode: "^1.105.0"
    }
  };
  await writeFile(path.join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await mkdir(path.join(root, "entrypoints"));
  await writeFile(path.join(root, ENTRY_FILE), entrySource(BUILT.COMMAND));
  await run(process.execPath, [path.join(REPOSITORY, "src", "cli.ts"), "build"], { cwd: root });
  const vsix = path.join(root, `${BUILT.NAME}.vsix`);
  const vsce = path.join(REPOSITORY, "node_modules", "@vscode", "vsce", "vsce");
  await run(
    process.execPath,
    [vsce, "package", "--no-dependencies", "--target", BUILT.TARGET, "--allow-missing-repository", "--out", vsix],
    { cwd: root }
  );
  return vsix;
}

export const binaryCases: Case[] = [
  {
    change: "binary dependencies: a native addon and a .wasm while developing",
    async run(context) {
      await installPackages(context.fixture.root);
      await context.fixture.write({
        name: ENTRY_FILE,
        text: entrySource(DEV_COMMAND)
      });
      await context.host({
        code: `return await vscode.commands.executeCommand("${DEV_COMMAND}").catch(error => String(error))`,
        expected: EXPECTED
      });
      await context.fixture.remove(ENTRY_FILE);
    }
  },
  {
    change: "binary dependencies: built, packaged with vsce and installed",
    async run(context) {
      const vsix = await packaged(context);
      await context.ask(
        `await vscode.commands.executeCommand("workbench.extensions.installExtension", vscode.Uri.file(${JSON.stringify(vsix)}))`
      );
      await context.host({
        code: `const found = vscode.extensions.getExtension("${BUILT.ID}");
  if (!found) return "not installed";
  await found.activate();
  return \`\${vscode.Uri.file(found.extensionPath).path}: \${await vscode.commands.executeCommand("${BUILT.COMMAND}").catch(error => String(error))}\``,
        expected: `/extensions/${BUILT.ID}-${FIXTURE.VERSION}: ${EXPECTED}`
      });
    }
  }
];
