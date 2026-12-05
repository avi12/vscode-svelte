// `vscode-svelte package` and `vscode-svelte publish`: builds the extension, then hands over to the official `vsce`
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { addPlugins } from "./plugins.ts";

/** The build bundles the dependencies, or copies them beside the bundles, so `vsce` has none to collect. */
const NO_DEPENDENCIES = "--no-dependencies";
const VSCE_PACKAGE = "@vscode/vsce";
const VsceCommand = {
  PACKAGE: "package",
  PUBLISH: "publish"
} as const;
const OUT_FLAGS = ["--out", "-o"];
/** What only packaging takes: `vsce publish` refuses it with a package already made. */
const TARGET_FLAGS = ["--target", "-t"];

/** A `vsce` run. */
interface VsceRun {
  /** The extension folder. */
  root: string;
  args: string[];
}

/** What {@link packageExtension} and {@link publishExtension} work on. */
interface Publication {
  /** The extension folder. */
  root: string;
  /** Passed on to `vsce` as they are. */
  vsceArguments: string[];
  /** Builds, and answers the `index.js` of each TypeScript server plugin. */
  build: () => Promise<readonly string[]>;
  /** Runs `vsce` and answers its exit code. */
  runVsce?: (run: VsceRun) => Promise<number>;
}

/** Runs `vsce` on this terminal, so it asks and authenticates by itself: no credential passes through here. */
async function spawnVsce({ root, args }: VsceRun) {
  const manifest = createRequire(import.meta.url).resolve(`${VSCE_PACKAGE}/package.json`);
  const vsce = spawn(process.execPath, [path.join(path.dirname(manifest), "vsce"), ...args], {
    cwd: root,
    stdio: "inherit"
  });
  const [code] = await once(vsce, "exit");
  return typeof code === "number" ? code : 1;
}

/** `args` without each of `flags` and its value, and the last value given. */
function takeFlag({ args, flags }: { args: readonly string[]; flags: readonly string[] }) {
  const rest: string[] = [];
  let value: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? "";
    const [flag = "", ...joined] = argument.split("=");
    if (!flags.includes(flag)) {
      rest.push(argument);
      continue;
    }

    if (joined.length > 0) {
      value = joined.join("=");
      continue;
    }

    index += 1;
    value = args[index];
  }
  return {
    rest,
    value
  };
}

/**
 * Packages into a folder of its own, adds the plugins, and hands the VSIX to `use`; answers `vsce`'s exit code when
 * it fails.
 */
async function withPluginPackage({
  root,
  args,
  plugins,
  runVsce,
  use
}: {
  root: string;
  args: readonly string[];
  plugins: readonly string[];
  runVsce: NonNullable<Publication["runVsce"]>;
  use: (vsix: string) => Promise<number>;
}) {
  const folder = await mkdtemp(path.join(tmpdir(), "vscode-svelte-vsix-"));
  try {
    const status = await runVsce({
      root,
      args: [VsceCommand.PACKAGE, NO_DEPENDENCIES, ...args, "--out", folder]
    });
    if (status !== 0) {
      return status;
    }

    const [name] = await readdir(folder);
    if (name === undefined) {
      throw new Error("vsce wrote no package");
    }

    const vsix = path.join(folder, name);
    await addPlugins({
      vsix,
      entries: plugins
    });
    return await use(vsix);
  } finally {
    await rm(folder, {
      recursive: true,
      force: true
    });
  }
}

/** Builds the extension and packages it; a failed build packages nothing. Answers `vsce`'s exit code. */
export async function packageExtension({ root, vsceArguments, build, runVsce = spawnVsce }: Publication) {
  const plugins = await build();
  if (plugins.length === 0) {
    return runVsce({
      root,
      args: [VsceCommand.PACKAGE, NO_DEPENDENCIES, ...vsceArguments]
    });
  }

  const { rest, value: out } = takeFlag({
    args: vsceArguments,
    flags: OUT_FLAGS
  });
  return withPluginPackage({
    root,
    args: rest,
    plugins,
    runVsce,
    async use(vsix) {
      const wanted = path.resolve(root, out ?? ".");
      const isFile = wanted.endsWith(".vsix");
      const target = isFile ? wanted : path.join(wanted, path.basename(vsix));
      await copyFile(vsix, target);
      console.log(`Packaged with its TypeScript server plugins: ${target}`);
      return 0;
    }
  });
}

/** Builds the extension and publishes it; a failed build publishes nothing. Answers `vsce`'s exit code. */
export async function publishExtension({ root, vsceArguments, build, runVsce = spawnVsce }: Publication) {
  const plugins = await build();
  if (plugins.length === 0) {
    return runVsce({
      root,
      args: [VsceCommand.PUBLISH, NO_DEPENDENCIES, ...vsceArguments]
    });
  }

  const { rest, value: target } = takeFlag({
    args: vsceArguments,
    flags: TARGET_FLAGS
  });
  return withPluginPackage({
    root,
    args: [...(target === undefined ? [] : ["--target", target]), ...rest.filter(flag => flag === "--pre-release")],
    plugins,
    runVsce,
    use: vsix =>
      runVsce({
        root,
        args: [VsceCommand.PUBLISH, NO_DEPENDENCIES, "--packagePath", vsix, ...rest]
      })
  });
}
