// Applies the plan of the companions `vscode-dev` writes, in either extension host, and gives the running extension
// the source manifest's entries as its own

import type * as vscodeTypes from "vscode";

import { describeError } from "#runtime/host/log.ts";
import { messageOf } from "#runtime/shared/zod/errors.ts";
import { extensionOf } from "#runtime/shared/zod/manifest.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";
import { adoptMarkdown, reloadMarkdown } from "#runtime/swap/public-api.ts";

import type * as chatSessionsTypes from "./chat-sessions.ts";
import { createReconciler } from "./extensions/reconcile.ts";
import type { Plan } from "./extensions/reconcile.ts";
import type { CompanionIo } from "./extensions/reconcile.ts";
import { declaresGated } from "./gated.ts";
import { noteCompanions } from "./manifest/documented-ids.ts";
import { noteTypeScriptProxy } from "./manifest/plugin-configurations.ts";
import { createRequirements } from "./manifest/requirements.ts";
import { messagesFor, translate } from "./manifest/translate.ts";
import { formatRouteFailure, Route, RouteError } from "./route-failure.ts";

function chatSessionsModule() {
  const loaded: typeof chatSessionsTypes = require("./chat-sessions.ts");
  return loaded;
}

/** Loaded once an extension declares chat sessions. */
let sessionsModule: typeof chatSessionsTypes | undefined;

/**
 * The carriers, which VS Code drops as a window loads, are wanted only where the window did not register the types off
 * the installed manifest.
 * @returns The plan without its carrier companions
 */
function withoutCarriers(plan: Plan) {
  return {
    ...plan,
    extensions: plan.extensions.filter(({ isBuiltin }) => !isBuiltin)
  };
}

/** Tells, once, that the companions of an older version were replaced, which may close the panel they held. */
function noteLegacy({ plan, removed, log }: { plan: Plan; removed: string[]; log: (message: string) => void }) {
  const isLegacyReplaced = removed.some(id => (plan.legacy ?? []).some(start => id.startsWith(start)));
  if (isLegacyReplaced) {
    log("View containers are held apart from their views from now on: the panel may close once now");
  }
}

/**
 * The chat session stand-ins, which load only for an extension that declares gated contributions; one that did keeps
 * them, so a type removed later is taken down.
 * @returns What puts the stand-ins right for the plan, once
 * its contributions are adopted, and whether the window registered the gated contributions off the installed manifest
 */
function chatSessionsFor({
  vscode,
  own,
  plan
}: {
  vscode: typeof vscodeTypes;
  own: Record<PropertyKey, unknown> | undefined;
  plan: Plan;
}) {
  const isDeclared = [own?.["contributes"], plan.contributes].some(declaresGated);
  const isNeeded = sessionsModule !== undefined || isDeclared;
  if (!own || !isNeeded) {
    return undefined;
  }

  const sessions = sessionsModule ?? chatSessionsModule();
  sessionsModule = sessions;
  const { loadedSessions, standInForSessions } = sessions;
  const standIns = loadedSessions(own);
  return (
    standIns && {
      isLoadedEnabled: standIns.isLoadedEnabled === true,
      put: () =>
        standInForSessions({
          vscode,
          standIns,
          contributes: plan.contributes
        })
    }
  );
}

/**
 * Makes the extension's description in this host hold the source manifest's entries. VS Code reads it where the
 * extension itself registers, such as `createRendererMessaging`, and what it contributes is its companions'.
 * @returns Whether the Markdown contribution came or went.
 * @throws When VS Code no longer lets it change.
 */
function adopt({
  description,
  plan,
  language
}: {
  description: Record<string, unknown> | undefined;
  plan: {
    contributes: unknown;
    manifest?: Record<string, unknown>;
    translations?: Plan["translations"];
  };
  /** The window's, which the `%key%` texts are shown in */
  language?: string;
}) {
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
    throw new RouteError(Route.MANIFEST, messageOf(error));
  }
}

/**
 * The extension's description as its context holds it and as `vscode.extensions` hands it to every extension of this
 * host, which VS Code may keep apart.
 */
function descriptionsOf({ vscode, context }: { vscode: typeof vscodeTypes; context: object }) {
  const own = extensionOf(context);
  const listed = own?.id === undefined ? undefined : vscode.extensions?.getExtension(own.id)?.packageJSON;
  return [...new Set([own?.packageJSON, listed])];
}

/**
 * `contributes` without the TypeScript server plugins: VS Code's TypeScript extension reads them off every extension
 * of this host, so it would load each one the companions contribute a second time.
 */
function ownContributions(contributes: unknown) {
  const entries = Object.entries(membersOf(contributes));
  return Object.fromEntries(entries.filter(([key]) => key !== "typescriptServerPlugins"));
}

/** Applies a plan of companion extensions to the running window. */
export function createPlanApplier(parts: {
  vscode: typeof vscodeTypes;
  /** The one VS Code activated the extension with */
  context: object;
  visibleViews: () => string[];
  log: (message: string) => void;
  /** Contributions were added, with these views */
  onAdded: (addedViews: string[]) => void;
  /** The plan as it is now, empty while there is none */
  readPlan: () => string;
  io: CompanionIo;
  timeout?: number;
  /** An extension the manifest now depends on was added */
  onDependencies?: () => void;
  /** Gives up what the successor will register */
  release?: (successor: string) => Promise<unknown>;
}) {
  const { vscode, context, visibleViews, log, onAdded, readPlan, io, timeout, onDependencies, release } = parts;
  /** The last plan read whole. */
  let current: Plan | undefined;
  /** What the Extensions view was last given. */
  let shown: string | undefined;
  const meet = createRequirements({
    vscode,
    log
  });

  async function refreshShown(plan: Plan) {
    const { presentation } = plan;
    const isChanged = shown !== undefined && presentation !== undefined && presentation !== shown;
    shown = presentation ?? shown;

    if (!isChanged) {
      return;
    }

    try {
      await io.refreshListing?.();
    } catch (error) {
      log(`Reload the window to see the new name, icon or description in the Extensions view: ${messageOf(error)}`);
    }
  }

  let reconciler: ReturnType<typeof createReconciler> | undefined;
  /** The plan applied, or reported as not applicable, so each is tried and said once. */
  let settled = "";

  let running: Promise<void> = Promise.resolve();
  /** The plan to apply now; nothing when it was applied or is half written. */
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

    return {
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
    const ownId = extensionOf(context)?.id;
    noteCompanions({
      ...(ownId !== undefined && {
        id: ownId
      }),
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
      standInSessions?.put();

      if (toggles.includes(true)) {
        reloadMarkdown({
          vscode,
          log
        });
      }

      const planned = standInSessions?.isLoadedEnabled ? withoutCarriers(plan) : plan;
      const { added, removed } = await (reconciler ??= createReconciler({
        vscode,
        io,
        visibleViews,
        ...(timeout !== undefined && {
          timeout
        })
      })).reconcile(planned);
      noteLegacy({
        plan,
        removed,
        log
      });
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
        log(`Could not swap the contributions: ${describeError(error)}`);
        // Not settled: the next look tries again
        settled = "";
      }
    }
  }

  /** Brings the companions in line with the latest plan. */
  function reconcile() {
    running = running.then(apply);
    return running;
  }

  /** The successor the registrations were given up for. */
  let releasedFor: string | undefined;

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
      log(`Reload the window to run ${successor.id}: ${messageOf(error)}`);
    }
  }

  return Object.assign(reconcile, {
    /** The last plan applied or being applied. */
    current: () => current,
    handOver
  });
}
