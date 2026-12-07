// The web part of the matrix: `vscode-dev --web` and a VS Code of its own, which runs the fixture in a web worker
// extension host
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { webContext, webStarted, webSurvivors } from "#matrix/cases/web-extension/context.ts";
import type { WebCase } from "#matrix/cases/web-extension/context.ts";
import { writeWebExtension } from "#matrix/fixtures/web-extension.ts";

import { devTools } from "./cdp.ts";
import { develop } from "./dev.ts";
import { assertInvisible } from "./invisibility.ts";
import { launch, prepare } from "./vscode.ts";
import { until } from "./wait.ts";

/** What `vscode-dev --web` says once the loader is written. */
const SERVING = "Does not work in a web extension host";
const SAMPLE = 300;
/** Where `vscode-dev --web` stages the fixture, in the extensions folder. */
const STAGED = path.join("vscode-svelte-web", "matrix.web-fixture");

interface WebRun {
  base: string;
  port: number;
  cases: WebCase[];
  /** What the loaders of the VS Code with the user data in `logs` wrote. */
  loaderLog: (logs: string) => Promise<string>;
  patience: number;
}

/** Each case's name with why it failed, empty for one that swapped in place. */
export async function runWebCases({ base, port, cases, loaderLog, patience }: WebRun) {
  const folder = path.join(base, "web");
  const sandbox = {
    base: folder,
    userData: path.join(folder, "user-data"),
    extensions: path.join(folder, "extensions"),
    workspace: path.join(folder, "workspace")
  };
  await mkdir(sandbox.extensions, { recursive: true });
  const root = await writeWebExtension({
    base: folder,
    port
  });
  await prepare(sandbox);
  const loop = develop({
    root,
    extensions: sandbox.extensions,
    args: ["--web"]
  });
  const logs = path.join(sandbox.userData, "logs");
  let editor: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    await until({
      read: async () => loop.said(),
      isMet: said => said.includes(SERVING),
      patience
    });
    editor = await launch({
      sandbox,
      token: randomUUID(),
      extra: [`--extensionDevelopmentPath=${path.join(sandbox.extensions, STAGED)}`, "--extensionDevelopmentKind=web"]
    });
    const web = webContext({
      root,
      tools: devTools(sandbox.userData),
      log: () => loaderLog(logs)
    });
    await until({
      read: () => web.tools.workbench("document.title"),
      isMet: Boolean,
      patience
    });
    await assertInvisible({
      root: editor.child.pid ?? 0,
      runner: process.ppid
    });
    await webStarted(web);
    const before = await webSurvivors(web);
    const results: {
      change: string;
      failure: string;
    }[] = [];
    for (const { change, run } of cases) {
      let failure = "";
      try {
        await run(web);
        const after = await webSurvivors(web);
        failure = after === before ? "" : `restarted: ${before} became ${after}`;
      } catch (error) {
        failure = String(error).replaceAll("\n", " ").slice(0, SAMPLE) || "failed";
      }

      results.push({
        change,
        failure
      });
      console.log(failure ? `FAIL  ${change}: ${failure}` : `pass  ${change}`);
    }
    return results;
  } catch (error) {
    // Such as a loader that did not start: every case fails with why
    console.error(
      `FAIL  the web extension host did not start: ${String(error)}
${await loaderLog(logs).catch(() => "")}`
    );
    return cases.map(({ change }) => ({
      change,
      failure: String(error).slice(0, SAMPLE)
    }));
  } finally {
    await writeFile(path.join(folder, "dev.log"), loop.said());
    await writeFile(path.join(folder, "loader.log"), await loaderLog(logs).catch(() => ""));
    // Only what this run started, each by its own process
    editor?.child.kill();
    loop.child.kill();
  }
}
