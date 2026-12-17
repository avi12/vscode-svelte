import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
// The hot swap matrix, run by `main.ts` on a desktop nobody sees: a real VS Code, the real dev loop, one change at a
// time, each followed by what must have survived it
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

import { contentCases } from "#matrix/cases/contributions/contents.ts";
import { platformCases } from "#matrix/cases/contributions/platform.ts";
import { surfaceCases } from "#matrix/cases/contributions/surfaces.ts";
import { languageDefineCases } from "#matrix/cases/defines/language.ts";
import { platformDefineCases } from "#matrix/cases/defines/platform.ts";
import { binaryCases } from "#matrix/cases/features/binaries.ts";
import { boxCases } from "#matrix/cases/features/boxes.ts";
import { declarationCases } from "#matrix/cases/features/declarations.ts";
import { l10nCases } from "#matrix/cases/features/l10n.ts";
import { terminalCases } from "#matrix/cases/features/terminal.ts";
import { typeScriptPluginCases } from "#matrix/cases/features/typescript-plugin.ts";
import { frameworkCases } from "#matrix/cases/framework.ts";
import { graphicsCases } from "#matrix/cases/graphics.ts";
import { fileCases } from "#matrix/cases/host/files.ts";
import { inflightCases } from "#matrix/cases/host/inflight.ts";
import { kindCases } from "#matrix/cases/host/kinds.ts";
import { operationCases } from "#matrix/cases/host/operations.ts";
import { rawVscodeCases } from "#matrix/cases/host/raw-vscode.ts";
import { pageSwapCases } from "#matrix/cases/page-swaps.ts";
import { requestServer } from "#matrix/cases/server.ts";
import { themeCases } from "#matrix/cases/theme.ts";
import { viteConfigCases } from "#matrix/cases/vite-config.ts";
import { webExtensionCases } from "#matrix/cases/web-extension/cases.ts";
import { bridgeCases } from "#matrix/cases/web/bridge.ts";
import { deviceCases } from "#matrix/cases/web/device.ts";
import { webHostCases } from "#matrix/cases/web/host.ts";
import { relayCases } from "#matrix/cases/web/relay.ts";
import { webviewCases } from "#matrix/cases/webview.ts";

import { context } from "./cases/context.ts";
import type { Case, Context } from "./cases/context.ts";
import { HELLO } from "./cases/reads.ts";
import { findFont, writeFixture, writeTheme } from "./fixtures/write.ts";
import { devTools } from "./lib/cdp.ts";
import { develop } from "./lib/dev.ts";
import { assertInvisible, watchInvisibility } from "./lib/invisibility.ts";
import { probe } from "./lib/probe.ts";
import { launch, prepare, sandboxIn } from "./lib/vscode.ts";
import { until } from "./lib/wait.ts";
import { runWebCases } from "./lib/web-host.ts";

const BASE_PORT = 5300;
const PORT_SPAN = 600;
const START_PATIENCE = 90_000;
const SEEN_SAMPLE = 300;
const SETTLED_MILLISECONDS = 6000;
const LOADER_LOG = "vscode-svelte.log";
/** What the loader says when a route it relies on no longer works. */
const ROUTE_FAILURE = "needs an update to restore this hot swap";

const { values } = parseArgs({
  options: {
    only: {
      type: "string"
    },
    out: {
      type: "string"
    }
  }
});

/** What no change may disturb: the extension host's process, and the window, which a reload would clear. */
async function survivors({ ask, tools }: Context) {
  const pid = await ask("return process.pid");
  await tools.workbench("window.matrixMark ??= Math.random()");
  const mark = await tools.workbench("window.matrixMark");
  return `process ${pid}, window ${mark}`;
}

/** Waits until no entrypoint has started anew for a while. */
async function settled({ ask }: Context) {
  let last: unknown;
  for (;;) {
    const now = await ask("return globalThis.hotFixture.runs.bystander");
    if (now === last) {
      return;
    }

    last = now;
    await delay(SETTLED_MILLISECONDS);
  }
}

async function attempt({ made, running, before }: { made: Case; running: Context; before: string }) {
  try {
    const bystander = "return globalThis.hotFixture.runs.bystander";
    const starts = await running.ask(bystander);
    await made.run(running);

    // A change that restarts everything may do so more than once; the next case starts after the last
    if (made.isRestartingAll) {
      await settled(running);
    }

    const after = await survivors(running);
    const startsAfter = await running.ask(bystander);
    const isBystanderRestarted = !made.isRestartingAll && startsAfter !== starts;
    if (isBystanderRestarted) {
      return "an unrelated entrypoint started anew";
    }

    const isDisturbed = after !== before;
    return isDisturbed ? `restarted: ${before} became ${after}` : "";
  } catch (error) {
    return String(error).replaceAll("\n", " ").slice(0, SEEN_SAMPLE) || "failed";
  }
}

/** What the loader wrote to its output channel. */
async function loaderLog(logs: string) {
  // Before VS Code has written any, there is nothing yet, and a run that failed early must say why it did
  const files = await readdir(logs, { recursive: true }).catch(() => []);
  const texts = await Promise.all(
    files.filter(file => file.endsWith(LOADER_LOG)).map(file => readFile(path.join(logs, file), "utf8"))
  );
  return texts.join("");
}

async function sandboxed() {
  const base = await mkdtemp(path.join(tmpdir(), "hot-matrix-"));
  const sandbox = sandboxIn({
    base,
    workspace: "fixture"
  });
  await mkdir(sandbox.extensions, { recursive: true });
  const port = BASE_PORT + Math.floor(Math.random() * PORT_SPAN);
  const fixture = await writeFixture({
    base,
    extensions: sandbox.extensions,
    port
  });
  const font = await findFont(path.join(homedir(), ".cache", "vscode-svelte", "vscode-test"));
  const theme = await writeTheme({
    base,
    extensions: sandbox.extensions,
    font
  });
  await prepare(sandbox);
  return {
    sandbox,
    fixture,
    theme
  };
}

function isWanted({ change }: { change: string }) {
  return values.only === undefined || new RegExp(values.only, "u").test(change);
}

async function run({ running, base }: { running: Context; base: string }) {
  const before = await survivors(running);
  const cases = [
    ...kindCases,
    ...fileCases,
    ...rawVscodeCases,
    ...inflightCases,
    ...operationCases,
    ...webviewCases,
    ...pageSwapCases,
    ...viteConfigCases,
    ...graphicsCases,
    ...surfaceCases,
    ...contentCases,
    ...platformCases,
    ...languageDefineCases,
    ...platformDefineCases,
    ...terminalCases,
    ...boxCases,
    ...l10nCases,
    ...declarationCases,
    ...binaryCases,
    ...typeScriptPluginCases,
    ...webHostCases,
    ...relayCases,
    ...bridgeCases,
    ...deviceCases,
    ...themeCases,
    ...frameworkCases
  ].filter(isWanted);
  const results: {
    change: string;
    failure: string;
  }[] = [];
  for (const made of cases) {
    const failure = await attempt({
      made,
      running,
      before
    });
    results.push({
      change: made.change,
      failure
    });
    console.log(failure ? `FAIL  ${made.change}: ${failure}` : `pass  ${made.change}`);
    await writeFile(path.join(base, "dev.log"), running.said());
  }

  const wanted = webExtensionCases.filter(isWanted);
  if (wanted.length > 0) {
    results.push(
      ...(await runWebCases({
        base,
        // Beyond the fixture's pages' ports
        port: BASE_PORT + PORT_SPAN + Math.floor(Math.random() * PORT_SPAN),
        cases: wanted,
        loaderLog,
        patience: START_PATIENCE
      }))
    );
  }

  const passed = results.filter(({ failure }) => !failure).length;
  console.log(`${passed} of ${results.length} changes swapped in place`);

  if (values.out !== undefined) {
    await writeFile(values.out, JSON.stringify(results, null, 2));
  }

  return passed === results.length;
}

async function main() {
  const { sandbox, fixture, theme } = await sandboxed();
  console.log(`Working in ${sandbox.base}`);
  const loops = [fixture.root, theme.root].map(root =>
    develop({
      root,
      extensions: sandbox.extensions
    })
  );
  function said() {
    return loops.map(loop => loop.said()).join("\n--- theme ---\n");
  }
  const server = await requestServer();
  const token = randomUUID();
  let editor: Awaited<ReturnType<typeof launch>> | undefined;
  // Ending this process ends the runner's job, and with it every process of the run
  const watch = watchInvisibility({
    runner: process.ppid,
    onShown(seen) {
      console.error(`STOPPED: invisibility is no longer proven: ${seen}`);
      process.exit(1);
    }
  });
  try {
    // Installed before VS Code starts, as the one reload after a first install would leave it
    await until({
      read: async () => loops.map(loop => loop.said()),
      isMet: texts => texts.every(text => text.includes("Swapping the changed contributions")),
      patience: START_PATIENCE
    });
    editor = await launch({
      sandbox,
      token
    });
    const ask = probe({
      portFile: editor.portFile,
      token
    });
    const tools = devTools(sandbox.userData);
    await until({
      read: () => ask("return 1"),
      isMet: seen => seen === 1,
      patience: START_PATIENCE
    });
    await until({
      read: () => tools.workbench("document.title"),
      isMet: Boolean,
      patience: START_PATIENCE
    });
    const windows = await assertInvisible({
      root: editor.child.pid ?? 0,
      runner: process.ppid
    });
    console.log(`Invisible: ${windows} window(s), all on the private desktop`);
    await until({
      read: () => ask(HELLO),
      isMet: seen => JSON.stringify(seen)?.includes("hello-v1") === true,
      patience: START_PATIENCE
    });
    const running = context({
      fixture: fixture.root,
      theme: theme.root,
      ask,
      tools,
      said,
      log: () => loaderLog(path.join(sandbox.userData, "logs")),
      server
    });
    const isEveryOnePassing = await run({
      running,
      base: sandbox.base
    });
    const routes = await loaderLog(path.join(sandbox.userData, "logs"));
    const isRouteBroken = routes.includes(ROUTE_FAILURE);
    if (isRouteBroken) {
      console.log("FAIL  a hot swap route failed; see loader.log");
    }

    process.exitCode = isEveryOnePassing && !isRouteBroken ? 0 : 1;
  } finally {
    watch.stop();
    await writeFile(path.join(sandbox.base, "dev.log"), said());
    await writeFile(path.join(sandbox.base, "loader.log"), await loaderLog(path.join(sandbox.userData, "logs")));
    server.close();
    // Only what this run started, each by its own process
    editor?.child.kill();
    for (const loop of loops) {
      loop.child.kill();
    }
  }
}

await main();
process.exit();
