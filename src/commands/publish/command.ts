// `vscode-svelte publish`: builds the extension, then hands over to the official `vsce publish`
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import path from "node:path";

/** The build bundles the dependencies, or copies them beside the bundles, so `vsce` has none to collect. */
const VSCE_ARGUMENTS = ["publish", "--no-dependencies"] as const;
const VSCE_PACKAGE = "@vscode/vsce";

/** A `vsce` run. */
interface VsceRun {
  /** The extension folder. */
  root: string;
  args: string[];
}

/** What {@link publishExtension} publishes. */
interface Publication {
  /** The extension folder. */
  root: string;
  /** Passed on to `vsce publish` as they are. */
  vsceArguments: string[];
  build: () => Promise<unknown>;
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

/** Builds the extension and publishes it; a failed build publishes nothing. Answers `vsce`'s exit code. */
export async function publishExtension({ root, vsceArguments, build, runVsce = spawnVsce }: Publication) {
  await build();
  return runVsce({
    root,
    args: [...VSCE_ARGUMENTS, ...vsceArguments]
  });
}
