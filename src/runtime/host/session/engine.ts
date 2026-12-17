// The module runner the entrypoints are evaluated by, and the swapper that applies edits to them

import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";
import type { Core } from "#runtime/host/core.ts";
import type { Generations } from "#runtime/host/generations.ts";
import type { Log } from "#runtime/host/log.ts";
import { createOwnerLookup } from "#runtime/host/module-graph.ts";
import type { createReporter } from "#runtime/host/problems/reporter.ts";
import { createSwapper } from "#runtime/host/swapper.ts";
import type { createLiveApi } from "#runtime/live-api.ts";
import type { LoaderOptions } from "#runtime/native/options.ts";
import type { GenerationClock } from "#runtime/relay/generation-clock.ts";

import { nativeRunnerModule } from "./modules.ts";

/** Starts the runner, if none was handed over, and the swapper on it. */
export async function startEngine({
  core,
  options,
  live,
  generations,
  clock,
  discover,
  log,
  beforeStart,
  reporter
}: {
  core: Core;
  options: LoaderOptions;
  live: ReturnType<typeof createLiveApi>;
  generations: Generations;
  clock: GenerationClock;
  discover: () => HostEntrypoint[];
  log: Log;
  beforeStart: () => Promise<unknown>;
  reporter?: ReturnType<typeof createReporter>;
}) {
  const { ports } = core;

  function relay() {
    if (!core.relay) {
      throw new TypeError("The relay is closed");
    }

    return core.relay;
  }

  function host() {
    if (!core.host) {
      throw new TypeError("The module runner is closed");
    }

    return core.host;
  }

  function createRunner() {
    const { createNativeRunner } = nativeRunnerModule();
    return createNativeRunner({
      options,
      api: live.api,
      fetch: (...args) => relay().fetch(...args),
      handles: live.handles,
      log: message => ports.log(message),
      async onEdited(ids) {
        await ports.recordEdits(ids);
      },
      onReconfigured: () => ports.reconfigure()
    });
  }

  core.host ??= await createRunner();
  ports.ownerOf = () =>
    createOwnerLookup({
      evaluatedModules: host().runner.evaluatedModules,
      discover
    })();

  async function replaceRunner() {
    const next = await createRunner();
    const previous = core.host;
    core.host = next;
    await previous?.runner.close();
    await previous?.server.close();
  }

  const swapper = createSwapper({
    runner: () => host().runner,
    replaceRunner,
    generations,
    clock,
    runInScope: live.runInScope,
    log,
    root: options.root,
    discover,
    beforeStart,
    reporter,
    state: core.swapper
  });
  ports.recordEdits = swapper.record;
  ports.reconfigure = swapper.reconfigure;
  return swapper;
}
