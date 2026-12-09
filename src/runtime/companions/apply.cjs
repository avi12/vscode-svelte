// @ts-check
// Applies the plan of the companions `vscode-dev` writes, in either extension host, and gives the running extension
// the source manifest's entries as its own
"use strict";
const { noteCompanions } = require("./manifest/documented-ids.cjs");
const { noteTypeScriptProxy } = require("./manifest/plugin-configurations.cjs");
const { createRequirements } = require("./manifest/requirements.cjs");
const { messagesFor, translate } = require("./manifest/translate.cjs");
const { adoptMarkdown, reloadMarkdown } = require("../swap/public-api.cjs");
const { createReconciler } = require("./extensions/reconcile.cjs");
const { formatRouteFailure, Route, RouteError } = require("./route-failure.cjs");

/** @typedef {import("./extensions/reconcile.cjs").Plan} Plan */

/** Loaded once an extension declares chat sessions. @type {typeof import("./chat-sessions.cjs") | undefined} */
let sessionsModule;

/** Whether any of the contributions name a chat session type. @param {unknown[]} contributions */
function declaresSessions(contributions) {
  return contributions.some(contributes => {
    const sessions = Object(contributes).chatSessions;
    return Array.isArray(sessions) && sessions.length > 0;
  });
}

/**
 * The chat session stand-ins, which load only for an extension that declares chat sessions; one that did keeps them, so
 * a type removed later is taken down.
 * @param {{ vscode: any, own: Record<PropertyKey, any> | undefined, plan: Plan }} parts
 * @returns {(() => void) | undefined} Puts the stand-ins right for the plan, once its contributions are adopted
 */
function chatSessionsFor({ vscode, own, plan }) {
  const isDeclared = declaresSessions([own?.["contributes"], plan.contributes]);
  const isNeeded = sessionsModule !== undefined || isDeclared;
  if (!own || !isNeeded) {
    return undefined;
  }

  sessionsModule ??= require("./chat-sessions.cjs");
  const { loadedSessions, standInForSessions } = sessionsModule;
  const standIns = loadedSessions(own);
  return (
    standIns &&
    (() =>
      standInForSessions({
        vscode,
        standIns,
        contributes: plan.contributes
      }))
  );
}

/**
 * Makes the extension's description in this host hold the source manifest's entries. VS Code reads it where the
 * extension itself registers, such as `createRendererMessaging`, and what it contributes is its companions'.
 * @param {object} parts
 * @param {Record<string, unknown> | undefined} parts.description
 * @param {{ contributes: unknown, manifest?: Record<string, unknown>, translations?: any }} parts.plan
 * @param {string} [parts.language] The window's, which the `%key%` texts are shown in
 * @returns {boolean} Whether the Markdown contribution came or went.
 * @throws {RouteError} When VS Code no longer lets it change.
 */
function adopt({ description, plan, language }) {
  if (!description) {
    return false;
  }

  const messages = messagesFor({
    translations: plan.translations,
    language
  });
  try {
    const { contributes, isToggled } = adoptMarkdown({
      description,
      contributes: ownContributions(plan.contributes)
    });
    Object.assign(
      description,
      translate({
        value: plan.manifest ?? {},
        messages
      }),
      {
        contributes: translate({
          value: contributes,
          messages
        })
      }
    );
    return isToggled;
  } catch (error) {
    throw new RouteError(Route.MANIFEST, Object(error).message);
  }
}

/**
 * The extension's description as its context holds it and as `vscode.extensions` hands it to every extension of this
 * host, which VS Code may keep apart.
 * @param {{ vscode: typeof import("vscode"), context: object }} parts
 * @returns {(Record<string, unknown> | undefined)[]}
 */
function descriptionsOf({ vscode, context }) {
  const own = Object(context).extension;
  const listed = own && vscode.extensions?.getExtension(own.id)?.packageJSON;
  return [...new Set([own?.packageJSON, listed])];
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

/**
 * @param {object} parts
 * @param {typeof import("vscode")} parts.vscode
 * @param {object} parts.context The one VS Code activated the extension with
 * @param {() => string[]} parts.visibleViews
 * @param {(message: string) => void} parts.log
 * @param {(addedViews: string[]) => void} parts.onAdded  Contributions were added, with these views
 * @param {() => string} parts.readPlan  The plan as it is now, empty while there is none
 * @param {import("./extensions/reconcile.cjs").CompanionIo} parts.io
 * @param {number} [parts.timeout]
 * @param {() => void} [parts.onDependencies]  An extension the manifest now depends on was added
 * @param {(successor: string) => Promise<unknown>} [parts.release]  Gives up what the successor will register
 * @param {() => string[]} [parts.openViews]  The ids of the webview views that hold a page
 */
function createPlanApplier(parts) {
  const { vscode, context, visibleViews, log, onAdded, readPlan, io, timeout, onDependencies, release } = parts;
  const { openViews = () => [] } = parts;
  /** The last plan read whole. @type {Plan | undefined} */
  let current;
  /** What the Extensions view was last given. @type {string | undefined} */
  let shown;
  const meet = createRequirements({
    vscode,
    log
  });

  /** @param {Plan} plan */
  async function refreshShown(plan) {
    const { presentation } = plan;
    const isChanged = shown !== undefined && presentation !== undefined && presentation !== shown;
    shown = presentation ?? shown;

    if (!isChanged) {
      return;
    }

    try {
      await io.refreshListing?.();
    } catch (error) {
      log(
        `Reload the window to see the new name, icon or description in the Extensions view: ${Object(error).message}`
      );
    }
  }

  /** @type {ReturnType<typeof createReconciler> | undefined} */
  let reconciler;
  /** The plan applied, or reported as not applicable, so each is tried and said once. */
  let settled = "";
  /** @type {Promise<void>} */
  let running = Promise.resolve();
  /** The successor a rename is said to wait for, while views of this extension are open. @type {string | undefined} */
  let pendingFor;

  /**
   * Handing over removes this extension, and VS Code closes the views it contributes with it: a rename waits for them,
   * and until then the plan before it stays in force.
   * @param {Plan} plan
   */
  function isHeldByViews({ successor }) {
    const views = successor ? openViews() : [];
    const isHeld = views.length > 0;
    const isNews = isHeld && pendingFor !== successor?.id;
    if (isNews) {
      log(
        `Pending: the rename to ${successor?.id} waits for the open views ${views.join(", ")}; hide them or reload the window`
      );
    }

    pendingFor = isHeld ? successor?.id : undefined;
    return isHeld;
  }

  /** The plan to apply now; nothing when it was applied, is half written or has to wait. */
  function unsettled() {
    const text = readPlan();
    if (text === "" || text === settled) {
      return undefined;
    }

    let plan;
    try {
      plan = JSON.parse(text);
    } catch {
      // Half written; the next look reads it whole
      return undefined;
    }

    return isHeldByViews(plan)
      ? undefined
      : {
          text,
          plan
        };
  }

  async function apply() {
    const next = unsettled();
    if (!next) {
      return;
    }

    const { text, plan } = next;
    settled = text;
    current = plan;
    noteCompanions({
      id: Object(context).extension?.id,
      extensions: plan.extensions
    });
    try {
      noteTypeScriptProxy(plan.typescriptProxy);
      const descriptions = [
        ...descriptionsOf({
          vscode,
          context
        })
      ];
      const [own] = descriptions;
      const standInSessions = chatSessionsFor({
        vscode,
        own,
        plan
      });
      const toggles = descriptions.map(description =>
        adopt({
          description,
          plan,
          language: vscode.env?.language
        })
      );
      standInSessions?.();

      if (toggles.includes(true)) {
        reloadMarkdown({
          vscode,
          log
        });
      }

      const { added, removed } = await (reconciler ??= createReconciler({
        vscode,
        io,
        visibleViews,
        ...(timeout !== undefined && {
          timeout
        })
      })).reconcile(plan);
      await io.markSeeded?.(plan);
      const isDependencyAdded = io.isInstalling !== false && (await meet(plan.manifest ?? {}));
      await refreshShown(plan);
      const isSwapped = added.length > 0 || removed.length > 0;
      if (isSwapped) {
        log(`Swapped the contributions: ${added.length} added, ${removed.length} removed`);
      }

      if (added.length > 0) {
        onAdded(added.flatMap(({ views }) => views));
      }

      if (isDependencyAdded) {
        onDependencies?.();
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

  /** The successor the registrations were given up for. @type {string | undefined} */
  let releasedFor;

  /** Hands a renamed extension over to its successor, once the code of this one has ended. */
  async function handOver() {
    const successor = current?.successor;
    if (!successor) {
      releasedFor = undefined;
      return;
    }

    if (!io.handOver) {
      return;
    }

    try {
      // VS Code starts the successor as it is added, so nothing may still hold what it registers
      if (releasedFor !== successor.id) {
        releasedFor = successor.id;
        await release?.(successor.id);
      }

      if (await io.handOver(successor)) {
        log(`Handed over to ${successor.id}`);
      }
    } catch (error) {
      log(`Reload the window to run ${successor.id}: ${Object(error).message}`);
    }
  }

  return Object.assign(reconcile, {
    /** Whether a rename waits for open views, so the plan is to be looked at again. */
    isPending: () => pendingFor !== undefined,
    /** The last plan applied or being applied. */
    current: () => current,
    handOver
  });
}

module.exports = { createPlanApplier };
