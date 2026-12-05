// @ts-check
// Follows the plan of the installed extension's companions: applies it when the loader starts and each time
// `vscode-dev` writes another, and gives the running extension the source manifest's entries as its own.
"use strict";
const { readFileSync, unwatchFile, watchFile } = require("node:fs");
const path = require("node:path");
const { createReconciler } = require("./reconcile.cjs");
const { formatRouteFailure, Route, RouteError } = require("./route-failure.cjs");

/** In the installed extension's folder. Must match `vscode-dev`. */
const PLAN_PATH = ["vscode-svelte-hot", "plan.json"];
const POLL_MILLISECONDS = 300;
/** Beside the plan: the new bundles the host modules run. Must match `vscode-dev`. */
const BUNDLES_FILE = "bundles.json";

/** A manifest text VS Code translates, which what it holds already has translated. */
const PLACEHOLDER = /^%.+%$/u;

/**
 * Makes the extension's description in this host hold the source manifest's entries. VS Code reads it where the
 * extension itself registers, such as `createRendererMessaging`, and what it contributes is its companions'.
 * @param {object} parts
 * @param {Record<string, unknown> | undefined} parts.description
 * @param {{ contributes: unknown, manifest?: Record<string, unknown> }} parts.plan
 * @throws {RouteError} When VS Code no longer lets it change.
 */
function adopt({ description, plan }) {
  if (!description) {
    return;
  }

  const texts = Object.entries(plan.manifest ?? {}).filter(
    ([, value]) => typeof value !== "string" || !PLACEHOLDER.test(value)
  );
  try {
    Object.assign(description, Object.fromEntries(texts), { contributes: ownContributions(plan.contributes) });
  } catch (error) {
    throw new RouteError(Route.MANIFEST, Object(error).message);
  }
}

/**
 * `contributes` without the TypeScript server plugins: VS Code's TypeScript extension reads them off every extension
 * of this host, so it would load each one the companions contribute a second time.
 * @param {unknown} contributes
 */
function ownContributions(contributes) {
  const entries = Object.entries(Object(contributes));
  return Object.fromEntries(entries.filter(([key]) => key !== "typescriptServerPlugins"));
}

/** What `file` holds, nothing while it does not exist. @param {string} file */
function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/**
 * @param {object} parts
 * @param {typeof import("vscode")} parts.vscode
 * @param {import("vscode").ExtensionContext} parts.context
 * @param {() => string[]} parts.visibleViews
 * @param {(message: string) => void} parts.log
 * @param {(addedViews: string[]) => void} parts.onAdded  Contributions were added, with these views
 * @param {number} [parts.timeout]
 */
function followCompanions({ vscode, context, visibleViews, log, onAdded, timeout }) {
  // A context of no installed extension, as a test's, has no plan
  const file = path.join(context.extensionPath ?? "", ...PLAN_PATH);
  /** @type {ReturnType<typeof createReconciler> | undefined} */
  let reconciler;
  function createOwnReconciler() {
    return createReconciler({
      vscode,
      context,
      visibleViews,
      ...(timeout !== undefined && {
        timeout
      })
    });
  }
  /** The plan applied, or reported as not applicable, so each is tried and said once. */
  let settled = "";
  /** @type {Promise<void>} */
  let running = Promise.resolve();

  async function apply() {
    const text = readText(file);
    if (text === "" || text === settled) {
      return;
    }

    let plan;
    try {
      plan = JSON.parse(text);
    } catch {
      // Half written; the next look reads it whole
      return;
    }

    settled = text;
    try {
      adopt({
        description: context.extension?.packageJSON,
        plan
      });
      const { added, removed } = await (reconciler ??= createOwnReconciler()).reconcile(plan);
      const isSwapped = added.length > 0 || removed.length > 0;
      if (isSwapped) {
        log(`Swapped the contributions: ${added.length} added, ${removed.length} removed`);
      }

      if (added.length > 0) {
        onAdded(added.flatMap(({ views }) => views));
      }
    } catch (error) {
      if (error instanceof RouteError) {
        const message = formatRouteFailure({
          error,
          version: vscode.version
        });
        log(message);
        void vscode.window.showWarningMessage(message);
      } else {
        log(`Could not swap the contributions: ${Object(error).stack ?? error}`);
        // Not settled: the next look tries again
        settled = "";
      }
    }
  }

  /** @returns {Promise<void>} Once the plan as it is now is applied, one swap at a time */
  function reconcile() {
    running = running.then(apply);
    return running;
  }

  return {
    reconcile,
    /** @param {(files: string[]) => void} onBundles  Called with the new bundles the host modules run */
    watchBundles(onBundles) {
      const bundles = path.join(path.dirname(file), BUNDLES_FILE);
      let last = readText(bundles);
      function listener() {
        const text = readText(bundles);
        // A half written one is read whole by a later look
        const isNew = text !== last && text.endsWith("}");
        if (isNew) {
          last = text;
          onBundles(JSON.parse(text).files);
        }
      }
      watchFile(bundles, { interval: POLL_MILLISECONDS }, listener);
      return () => unwatchFile(bundles, listener);
    },
    /** @param {() => void} onChange  Called for each new plan */
    watch(onChange) {
      function listener() {
        return onChange();
      }
      watchFile(file, { interval: POLL_MILLISECONDS }, listener);
      return () => unwatchFile(file, listener);
    }
  };
}

module.exports = { followCompanions };
