// What the bridge serves code from: `vscode-hot`, started anew when the options differ, and the bundles of the web
// runtime and of the dependencies
import { fileURLToPath } from "node:url";

import type { ScopeService } from "#commands/web-dev/awaits.ts";
import { bundleDependency, bundleRuntime } from "#commands/web-dev/bundles.ts";
import { startHot } from "#commands/web-dev/hot.ts";
import type { Hot } from "#commands/web-dev/hot.ts";
import type * as runner from "#runtime/native/options.ts";
import type { DependencyCode } from "#runtime/web/protocol.ts";
import type { importHostVite } from "#shared/vite/own-vite.ts";

import { createComputedImports } from "./computed-imports.ts";
import type { EventQueue } from "./events.ts";
import { describe, log } from "./report.ts";

/** Starts serving the extension of `options`. */
export function createServing({
  options: first,
  events,
  vite,
  scopes
}: {
  options: runner.LoaderOptions;
  scopes: ScopeService;
  events: EventQueue;
  vite: Awaited<ReturnType<typeof importHostVite>>;
}) {
  let options = first;
  let hot: Hot | undefined;
  const dependencies = new Map<string, Promise<DependencyCode>>();
  let runtime: Promise<string> | undefined;

  async function serveAnew() {
    events.reset();
    dependencies.clear();
    await hot?.close();
    hot = await startHot({
      options,
      log,
      onEdited: events.edited,
      onOutdated: () => restart(options),
      scopes
    });
    events.wake();
  }

  let restarting = serveAnew();
  /** Starts the server anew with `next`, one start at a time. */
  function restart(next: runner.LoaderOptions) {
    options = next;
    restarting = restarting.then(serveAnew).catch(error => log(describe(error)));
    return restarting;
  }

  return {
    restart,
    /** The id of the project module that a computed specifier names, if there is one. */
    resolve: createComputedImports({
      vite,
      options: () => options
    }),
    get options() {
      return options;
    },
    /** Resolves once the start under way is done. */
    settled: () => restarting,
    async module(id: string) {
      if (!hot) {
        throw new Error("The dev server is not running; the log above says why");
      }

      return hot.module(id);
    },
    runtime() {
      runtime ??= bundleRuntime({
        vite,
        root: options.root
      });
      // A broken one is built anew when asked again
      runtime.catch(() => {
        runtime = undefined;
      });
      return runtime;
    },
    /** The web runtime's modules differ, so its bundle does too. */
    forgetRuntime() {
      runtime = undefined;
    },
    dependency(url: string) {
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
    },
    async close() {
      await hot?.close();
    }
  };
}

/** What {@link createServing} gives. */
export type Serving = ReturnType<typeof createServing>;
