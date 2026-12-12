// `vscode-svelte package` and `vscode-svelte publish`: builds the extension, then hands over to the official `vsce`
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { planPublication, PublishKind } from "./plan.ts";
import type { PublishPlan } from "./plan.ts";
import { addPluginFiles } from "./plugins.ts";

/** The environment variable `ovsx` reads its Open VSX token from; this code never reads its value. */
const OVSX_TOKEN_ENV = "OVSX_PAT";

/** The program that runs: `vsce` for the Marketplace, `ovsx` for Open VSX. */
type PublishTool = "vsce" | "ovsx";

/** A `vsce` or `ovsx` run. */
interface VsceRun {
  /** The extension folder. */
  root: string;
  args: string[];
  /** Which program; `vsce` when absent. */
  tool?: PublishTool;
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
  /** The environment the Open VSX token is looked for in. */
  env?: NodeJS.ProcessEnv;
}

/** Runs `vsce` or `ovsx` on this terminal, so it asks and authenticates by itself: the environment passes on untouched. */
async function spawnVsce({ root, args, tool = "vsce" }: VsceRun) {
  const isOvsx = tool === "ovsx";
  const require = createRequire(import.meta.url);
  const manifest = isOvsx ? require.resolve("ovsx/package.json") : require.resolve("@vscode/vsce/package.json");
  const bin = isOvsx ? path.join("bin", "ovsx") : "vsce";
  const vsce = spawn(process.execPath, [path.join(path.dirname(manifest), bin), ...args], {
    cwd: root,
    stdio: "inherit"
  });
  const [code] = await once(vsce, "exit");
  return typeof code === "number" ? code : 1;
}

/**
 * Packages into a folder of its own, adds the plugins, and hands the VSIX to `use`; answers `vsce`'s exit code when
 * it fails.
 */
async function withPluginPackage({
  root,
  plan,
  runVsce,
  use
}: {
  root: string;
  plan: {
    packageArguments: string[];
    pluginArguments: string[];
  };
  runVsce: NonNullable<Publication["runVsce"]>;
  use: (vsix: string) => Promise<number>;
}) {
  const folder = await mkdtemp(path.join(tmpdir(), "vscode-svelte-vsix-"));
  try {
    const status = await runVsce({
      root,
      args: [...plan.packageArguments, folder]
    });
    if (status !== 0) {
      return status;
    }

    const [name] = await readdir(folder);
    if (name === undefined) {
      throw new Error("vsce wrote no package");
    }

    const vsix = path.join(folder, name);
    await addPluginFiles({
      vsix,
      pluginArguments: plan.pluginArguments
    });
    return await use(vsix);
  } finally {
    await rm(folder, {
      recursive: true,
      force: true
    });
  }
}

/** One VSIX per target, in the plan's order, published to each registry in the plan's order; stops at the first failure. */
async function runReleases({
  root,
  plan,
  runVsce,
  env
}: {
  root: string;
  plan: Extract<PublishPlan, { mode: "release" }>;
  runVsce: NonNullable<Publication["runVsce"]>;
  env: NodeJS.ProcessEnv;
}) {
  if (plan.isOpenVsxTokenNeeded && !env[OVSX_TOKEN_ENV]) {
    console.error(`Open VSX needs a token: set ${OVSX_TOKEN_ENV} (https://open-vsx.org/user-settings/tokens)`);
    return 1;
  }

  for (const release of plan.releases) {
    const status = await withPluginPackage({
      root,
      plan: release,
      runVsce,
      async use(vsix) {
        for (const { tool, before, after } of release.publishes) {
          const code = await runVsce({
            root,
            tool,
            args: [...before, vsix, ...after]
          });
          if (code !== 0) {
            return code;
          }
        }

        return 0;
      }
    });
    if (status !== 0) {
      return status;
    }
  }

  return 0;
}

/** Builds the extension, then runs what `vscode-dev plan` says for `kind`; a failed build runs nothing. */
async function runPublication({
  kind,
  root,
  vsceArguments,
  build,
  runVsce = spawnVsce,
  env = process.env
}: Publication & { kind: (typeof PublishKind)[keyof typeof PublishKind] }) {
  const plugins = await build();
  const plan = planPublication({
    kind,
    root,
    vsceArguments,
    plugins
  });
  if (plan.mode === "release") {
    return runReleases({
      root,
      plan,
      runVsce,
      env
    });
  }

  if (plan.mode === "direct") {
    return runVsce({
      root,
      args: plan.args
    });
  }

  if (plan.mode === "package") {
    const { path: wanted, isFile } = plan.destination;
    return withPluginPackage({
      root,
      plan,
      runVsce,
      async use(vsix) {
        const target = isFile ? wanted : path.join(wanted, path.basename(vsix));
        await copyFile(vsix, target);
        console.log(`Packaged with its TypeScript server plugins: ${target}`);
        return 0;
      }
    });
  }

  return withPluginPackage({
    root,
    plan,
    runVsce,
    use: vsix =>
      runVsce({
        root,
        args: [...plan.before, vsix, ...plan.after]
      })
  });
}

/** Builds the extension and packages it; a failed build packages nothing. Answers `vsce`'s exit code. */
export function packageExtension(publication: Publication) {
  return runPublication({
    ...publication,
    kind: PublishKind.PACKAGE
  });
}

/** Builds the extension and publishes it; a failed build publishes nothing. Answers `vsce`'s exit code. */
export function publishExtension(publication: Publication) {
  return runPublication({
    ...publication,
    kind: PublishKind.PUBLISH
  });
}
