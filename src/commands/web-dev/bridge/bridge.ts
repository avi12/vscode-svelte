// The dev server's side of a web extension host: `vscode-hot` behind HTTP on the loopback address, which the loader in
// the web worker asks
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { startScopeService } from "#commands/web-dev/awaits.ts";
import { bundleLoader } from "#commands/web-dev/bundles.ts";
import { WEB_LIMITS } from "#commands/web-dev/limits.ts";
import { watchRuntime } from "#commands/web-dev/runtime-changes.ts";
import { companionRoutes, watchStaged } from "#commands/web-dev/staged.ts";
import type { Stage } from "#commands/web-dev/staged.ts";
import type * as runner from "#runtime/native/options.ts";
import { webEntryFiles } from "#shared/manifest/manifest.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

import { hostEntrypoints } from "./entrypoints.ts";
import { createEventQueue } from "./events.ts";
import { addressFor, listen, LOOPBACK } from "./http.ts";
import { log } from "./report.ts";
import { answerRoutes } from "./routes.ts";
import { createServing } from "./serving.ts";

/** Starts the server for the extension of `options`, and writes the loader to its manifest's `browser`. */
export async function startBridge({ options, staged }: { options: runner.LoaderOptions; staged: Stage }) {
  let stage = staged;
  const companions = companionRoutes(() => stage);
  const plan = companions.plan();
  const loaderFiles = webEntryFiles(stage.folder);
  const [loaderFile] = loaderFiles;
  const vite = await importHostVite();
  const address = addressFor(loaderFile);

  const events = createEventQueue({
    plan,
    entrypoints: () => hostEntrypoints(serving.options)
  });
  const scopes = startScopeService(ensureServerBinary({ name: Binary.PAGES }));
  const serving = createServing({
    options,
    events,
    vite,
    scopes
  });
  const stopWatching = watchRuntime({
    log,
    onChanged(modules) {
      serving.forgetRuntime();
      events.runtimeChanged(modules);
    }
  });
  const stopWatchingBundles = watchStaged({
    stage,
    onBundles: events.bundled,
    onAssets: events.assetsChanged
  });

  const { server, port } = await listen({
    port: address.port,
    token: address.token,
    answer: answerRoutes({
      serving,
      events,
      companions
    }),
    onSeen: events.seen
  });

  await serving.settled();
  const loader = await bundleLoader({
    vite,
    root: serving.options.root,
    url: `http://${LOOPBACK}:${port}/${address.token}`
  });
  mkdirSync(path.dirname(loaderFile), { recursive: true });
  for (const file of loaderFiles) {
    writeFileSync(file, loader);
  }
  const pages = new URL(serving.options.origin);
  log(
    [
      `Web extension: run VS Code with --extensionDevelopmentPath=${stage.folder} --extensionDevelopmentKind=web`,
      `Both servers listen on this machine alone. From another one, tunnel the ports: ssh -L ${port}:${LOOPBACK}:${port} ` +
        `-L ${pages.port}:${LOOPBACK}:${pages.port} <this machine>`,
      "Does not work in a web extension host:",
      ...WEB_LIMITS.map(limit => `  ${limit}`)
    ].join("\n")
  );

  return {
    /** Takes what the dev loop worked out; the server starts anew when it differs or `isRestartNeeded`. */
    async update({
      next,
      isRestartNeeded,
      staged: nextStage
    }: {
      next: runner.LoaderOptions;
      isRestartNeeded: boolean;
      staged: Stage;
    }) {
      stage = nextStage;
      events.planned(companions.plan());

      const isDifferent = isRestartNeeded || JSON.stringify(next) !== JSON.stringify(serving.options);
      if (isDifferent) {
        await serving.restart(next);
      }
    },
    async close() {
      // Ends a held request, whose timer would keep the process
      events.wake();
      server.close();
      server.closeAllConnections();
      stopWatching();
      stopWatchingBundles();
      await serving.close();
      scopes.close();
    }
  };
}
