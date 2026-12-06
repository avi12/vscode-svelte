// The dev server's side of a web extension host: `vscode-hot` behind HTTP on the loopback address, which the loader in
// the web worker asks. Only requests below the secret path the loader holds are answered
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { bundleDependency, bundleLoader, bundleRuntime } from "#commands/web-dev/bundles.ts";
import { startHot } from "#commands/web-dev/hot.ts";
import type { Hot } from "#commands/web-dev/hot.ts";
import { WEB_LIMITS } from "#commands/web-dev/limits.ts";
import { watchRuntime } from "#commands/web-dev/runtime-changes.ts";
import { companionRoutes, watchBundles } from "#commands/web-dev/staged.ts";
import type { Stage } from "#commands/web-dev/staged.ts";
import { discoverEntrypoints } from "#runtime/entrypoints/discover.cjs";
import type * as runner from "#runtime/native/options.cjs";
import { EVENT, planKey, ROUTE } from "#runtime/web/protocol.cjs";
import type { BridgeEvent } from "#runtime/web/protocol.cjs";
import { webEntryFiles } from "#shared/manifest/manifest.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

const LOOPBACK = "127.0.0.1";
/** How long a request for the next event is held. */
const HOLD_MILLISECONDS = 20_000;
/** How long after its last request the loader still counts as there. */
const PRESENT_MILLISECONDS = 30_000;
/** The address a loader written earlier holds, which an open window still asks. */
const WRITTEN_ADDRESS = /http:\/\/127\.0\.0\.1:(\d+)\/([\da-f-]{36})/u;
const STATUS = {
  OK: 200,
  NO_CONTENT: 204,
  NOT_FOUND: 404,
  FAILED: 500
} as const;

interface Asked {
  route: string;
  query: URLSearchParams;
  method: string;
  body: string;
}

function portable(file: string) {
  return realpathSync.native(file).replaceAll("\\", "/");
}

function readWritten(file: string) {
  try {
    return WRITTEN_ADDRESS.exec(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Starts the server for the extension of `options`, and writes the loader to its manifest's `browser`. */
export async function startBridge({ options: first, staged }: { options: runner.LoaderOptions; staged: Stage }) {
  let options = first;
  let stage = staged;
  const companions = companionRoutes(() => stage);
  let plan = companions.plan();
  let isPlanChanged = false;
  const loaderFiles = webEntryFiles(stage.folder);
  const [loaderFile] = loaderFiles;
  const vite = await importHostVite();
  const written = readWritten(loaderFile);
  const token = written?.[2] ?? randomUUID();

  let epoch = Date.now();
  let hot: Hot | undefined;
  let seenAt = 0;
  let command:
    | {
        ids: string[];
        done: () => void;
        isSent: boolean;
      }
    | undefined;
  let waiting: (() => void) | undefined;
  const dependencies = new Map<string, Promise<string>>();
  const runtimeChanges = new Set<string>();
  let runtime: Promise<string> | undefined;

  function log(message: string) {
    console.log(message);
  }

  function entrypoints() {
    const { hosts } = discoverEntrypoints({
      root: options.root,
      folder: options.entrypointsFolder,
      pageEntry: options.pageEntry
    });
    return hosts.map(({ name, file }) => ({
      name,
      file: portable(file)
    }));
  }

  /** Resolves once the loader applied the edits; at once when no loader is there to. */
  function onEdited(ids: string[]) {
    const isPresent = Date.now() - seenAt < PRESENT_MILLISECONDS;
    if (!isPresent) {
      return Promise.resolve();
    }

    const { promise, resolve } = Promise.withResolvers<void>();
    command = {
      ids,
      done: resolve,
      isSent: false
    };
    waiting?.();
    return promise;
  }

  async function serveAnew() {
    epoch += 1;
    command?.done();
    command = undefined;
    dependencies.clear();
    await hot?.close();
    hot = await startHot({
      options,
      log,
      onEdited,
      onOutdated: () => restart(options)
    });
    waiting?.();
  }

  let restarting = serveAnew();
  /** Starts the server anew with `next`, one start at a time. */
  function restart(next: runner.LoaderOptions) {
    options = next;
    restarting = restarting.then(serveAnew).catch(error => log(describe(error)));
    return restarting;
  }

  function runtimeBundle() {
    runtime ??= bundleRuntime({
      vite,
      root: options.root
    });
    // A broken one is built anew when asked again
    runtime.catch(() => {
      runtime = undefined;
    });
    return runtime;
  }

  const stopWatching = watchRuntime({
    log,
    onChanged(modules) {
      runtime = undefined;
      for (const name of modules) {
        runtimeChanges.add(name);
      }
      waiting?.();
    }
  });

  const bundles = new Set<string>();
  const stopWatchingBundles = watchBundles({
    stage,
    onBundles(files) {
      for (const file of files) {
        bundles.add(file);
      }
      waiting?.();
    }
  });

  function eventNow(heldPlan: string) {
    if (bundles.size > 0) {
      const ids = [...bundles];
      bundles.clear();
      return {
        type: EVENT.BUNDLES,
        epoch,
        ids,
        entrypoints: []
      };
    }

    const isPlanUnknown = isPlanChanged || heldPlan !== planKey(plan);
    if (isPlanUnknown) {
      isPlanChanged = false;
      return {
        type: EVENT.PLAN,
        epoch,
        ids: [],
        entrypoints: []
      };
    }

    if (runtimeChanges.size > 0) {
      const ids = [...runtimeChanges];
      runtimeChanges.clear();
      return {
        type: EVENT.RUNTIME,
        epoch,
        ids,
        entrypoints: []
      };
    }

    if (!command || command.isSent) {
      return undefined;
    }

    command.isSent = true;
    return {
      type: EVENT.UPDATE,
      epoch,
      ids: command.ids,
      entrypoints: entrypoints()
    };
  }

  async function next({ known, heldPlan }: { known: number; heldPlan: string }) {
    function emptyEvent(type: BridgeEvent["type"]) {
      return {
        type,
        epoch,
        ids: [],
        entrypoints: []
      } satisfies BridgeEvent;
    }

    await restarting;

    if (known !== epoch) {
      return emptyEvent(EVENT.RESET);
    }

    const ready = eventNow(heldPlan);
    if (ready) {
      return ready;
    }

    const { promise, resolve } = Promise.withResolvers<void>();
    // A newer request takes the older one's place
    waiting?.();
    waiting = resolve;
    const timer = setTimeout(resolve, HOLD_MILLISECONDS);
    await promise;
    clearTimeout(timer);
    await restarting;
    return known === epoch ? (eventNow(heldPlan) ?? emptyEvent(EVENT.IDLE)) : emptyEvent(EVENT.RESET);
  }

  async function code(make: () => Promise<string>) {
    try {
      return { code: await make() };
    } catch (error) {
      return { error: describe(error) };
    }
  }

  function dependency(url: string) {
    const known =
      dependencies.get(url) ??
      bundleDependency({
        vite,
        root: options.root,
        file: fileURLToPath(url)
      });
    dependencies.set(url, known);
    known.catch(() => dependencies.delete(url));
    return known;
  }

  async function answer({ route, query, method, body }: Asked) {
    await restarting;
    switch (route) {
      case ROUTE.HELLO:
        return {
          epoch,
          root: portable(options.root),
          entrypoints: entrypoints(),
          swapMessage: options.swapMessage,
          originGlobal: options.originGlobal,
          origin: options.origin
        };
      case ROUTE.NEXT:
        return next({
          known: Number(query.get("epoch")),
          heldPlan: query.get("plan") ?? ""
        });
      case ROUTE.APPLIED:
        command?.done();
        command = undefined;
        return {};
      case ROUTE.MODULE:
        return code(async () => {
          if (!hot) {
            throw new Error("The dev server is not running; the log above says why");
          }

          return hot.module(query.get("id") ?? "");
        });
      case ROUTE.PLAN:
        return { text: companions.plan() };
      case ROUTE.LIST:
        return method === "POST" ? companions.writeList(body) : companions.readList();
      case ROUTE.TOUCH:
        return companions.touch(body);
      case ROUTE.RUNTIME:
        return code(runtimeBundle);
      case ROUTE.DEPENDENCY:
        return code(() => dependency(query.get("url") ?? ""));
      default:
        return undefined;
    }
  }

  async function handle({ request, response }: { request: IncomingMessage; response: ServerResponse }) {
    // The web extension host asks from another origin, and Chrome asks first for a local address
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Private-Network", "true");

    if (request.method === "OPTIONS") {
      response.writeHead(STATUS.NO_CONTENT).end();
      return;
    }

    const { pathname, searchParams } = new URL(request.url ?? "/", `http://${LOOPBACK}`);
    const [, secret, route = ""] = pathname.split("/");
    if (secret !== token) {
      response.writeHead(STATUS.NOT_FOUND).end();
      return;
    }

    seenAt = Date.now();
    const answered = await answer({
      route,
      query: searchParams,
      method: request.method ?? "GET",
      body: await text(request)
    });
    seenAt = Date.now();
    const status = answered === undefined ? STATUS.NOT_FOUND : STATUS.OK;
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(answered ?? {}));
  }

  const server = createServer((request, response) => {
    handle({
      request,
      response
    }).catch(error => {
      log(describe(error));
      response.writeHead(STATUS.FAILED).end();
    });
  });
  /** On the port of the loader written before when it is free, else on any. */
  async function listen(port: number) {
    server.listen(port, LOOPBACK);
    await once(server, "listening");
  }
  try {
    await listen(Number(written?.[1] ?? 0));
  } catch {
    await listen(0);
  }

  await restarting;
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const loader = await bundleLoader({
    vite,
    root: options.root,
    url: `http://${LOOPBACK}:${port}/${token}`
  });
  mkdirSync(path.dirname(loaderFile), { recursive: true });
  for (const file of loaderFiles) {
    writeFileSync(file, loader);
  }
  const pages = new URL(options.origin);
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
      next: given,
      isRestartNeeded,
      staged: nextStage
    }: {
      next: runner.LoaderOptions;
      isRestartNeeded: boolean;
      staged: Stage;
    }) {
      stage = nextStage;
      const nextPlan = companions.plan();
      if (nextPlan !== plan) {
        plan = nextPlan;
        isPlanChanged = true;
        waiting?.();
      }

      const isDifferent = isRestartNeeded || JSON.stringify(given) !== JSON.stringify(options);
      if (isDifferent) {
        await restart(given);
      }
    },
    async close() {
      // Ends a held request, whose timer would keep the process
      waiting?.();
      server.close();
      server.closeAllConnections();
      stopWatching();
      stopWatchingBundles();
      await hot?.close();
    }
  };
}
