import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { publishExtension } from "./command.ts";

/** A ZIP with no entries: its end of central directory record alone. */
const EMPTY_ZIP = Buffer.from("504b0506000000000000000000000000000000000000", "hex");

/** An extension folder, which the plan runs in. */
function extensionFolder(context: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-publish-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  return root;
}

test("publishing builds first, then passes the arguments on to vsce", async context => {
  const root = extensionFolder(context);
  const steps: unknown[] = [];
  const status = await publishExtension({
    root,
    vsceArguments: ["minor", "--pre-release"],
    async build() {
      steps.push("build");
      return [];
    },
    async runVsce(run) {
      steps.push(run);
      return 2;
    }
  });

  assert.equal(status, 2);
  assert.deepEqual(steps, [
    "build",
    {
      root,
      args: ["publish", "--no-dependencies", "minor", "--pre-release"]
    }
  ]);
});

test("a failed build publishes nothing", async context => {
  let isPublished = false;
  await assert.rejects(
    publishExtension({
      root: extensionFolder(context),
      vsceArguments: [],
      build: () => Promise.reject(new Error("broken")),
      async runVsce() {
        isPublished = true;
        return 0;
      }
    }),
    /broken/
  );
  assert.equal(isPublished, false);
});

test("with a TypeScript server plugin, the package is made first and published as made", async context => {
  const root = extensionFolder(context);
  const folder = path.join(root, "node_modules", "hints");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "index.js"), "");
  writeFileSync(path.join(folder, "package.json"), "{}");
  const runs: string[][] = [];
  await publishExtension({
    root,
    vsceArguments: ["--target=win32-x64", "--pre-release", "--skip-duplicate"],
    build: async () => [path.join(folder, "index.js")],
    async runVsce({ args }) {
      runs.push(args);

      if (args[0] === "package") {
        writeFileSync(path.join(args.at(-1) ?? "", "hints.vsix"), EMPTY_ZIP);
      }

      return 0;
    }
  });

  const [packaging = [], publishing = []] = runs;
  assert.deepEqual(packaging.slice(0, -1), [
    "package",
    "--no-dependencies",
    "--target",
    "win32-x64",
    "--pre-release",
    "--out"
  ]);
  assert.deepEqual(publishing.slice(0, 3), ["publish", "--no-dependencies", "--packagePath"]);
  assert.deepEqual(publishing.slice(4), ["--pre-release", "--skip-duplicate"]);
});

/** Runs `vsce` and `ovsx` as fakes that write a VSIX when packaging; answers what ran. */
async function release({
  context,
  vsceArguments,
  env,
  failing
}: {
  context: TestContext;
  vsceArguments: string[];
  env: NodeJS.ProcessEnv;
  failing?: string;
}) {
  const root = extensionFolder(context);
  const runs: {
    tool: string | undefined;
    args: string[];
  }[] = [];
  const status = await publishExtension({
    root,
    vsceArguments,
    env,
    build: async () => [],
    async runVsce({ tool, args }) {
      runs.push({
        tool,
        args
      });
      const [command = ""] = args;
      if (command === "package") {
        const target = args[args.indexOf("--target") + 1] ?? "any";
        writeFileSync(path.join(args.at(-1) ?? "", `x-${target}.vsix`), EMPTY_ZIP);
      }

      return failing !== undefined && tool === failing ? 3 : 0;
    }
  });
  return {
    status,
    runs
  };
}

test("both registries: one VSIX per target, vsce then ovsx, and no token passes through", async context => {
  const { status, runs } = await release({
    context,
    vsceArguments: ["--registry", "both", "--target", "linux-x64", "web", "--skip-duplicate"],
    env: {
      OVSX_PAT: "secret"
    }
  });

  assert.equal(status, 0);
  const summary = runs.map(({ tool, args }) =>
    [tool ?? "vsce", args[0], args.some(argument => argument.includes("web"))].join(" ")
  );
  assert.deepEqual(summary, [
    "vsce package false",
    "vsce publish false",
    "ovsx publish false",
    "vsce package true",
    "vsce publish true",
    "ovsx publish true"
  ]);
  const ovsx = runs.find(run => run.tool === "ovsx");
  assert.ok(ovsx?.args[1]?.endsWith("x-linux-x64.vsix"));
  assert.deepEqual(ovsx?.args.slice(2), ["--skip-duplicate"]);
  assert.ok(!JSON.stringify(runs).includes("secret"));
});

test("Open VSX without OVSX_PAT stops before packaging", async context => {
  const { status, runs } = await release({
    context,
    vsceArguments: ["--registry", "openvsx"],
    env: {}
  });

  assert.equal(status, 1);
  assert.deepEqual(runs, []);
});

test("a failed publish stops the later targets", async context => {
  const { status, runs } = await release({
    context,
    vsceArguments: ["--registry", "openvsx", "--target", "web", "win32-x64"],
    env: {
      OVSX_PAT: "x"
    },
    failing: "ovsx"
  });

  assert.equal(status, 3);
  assert.equal(runs.filter(run => run.args[0] === "package").length, 1);
});
