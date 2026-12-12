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

const VSCE_PACKAGE = "@vscode/vsce";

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
  plan: Exclude<PublishPlan, { mode: "direct" }>;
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

/** Builds the extension, then runs what `vscode-dev plan` says for `kind`; a failed build runs nothing. */
async function runPublication({
  kind,
  root,
  vsceArguments,
  build,
  runVsce = spawnVsce
}: Publication & { kind: (typeof PublishKind)[keyof typeof PublishKind] }) {
  const plugins = await build();
  const plan = planPublication({
    kind,
    root,
    vsceArguments,
    plugins
  });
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
