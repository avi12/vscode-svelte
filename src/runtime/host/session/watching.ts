// What a running session listens to: signals from `dev`, and what changes in the workspace and the extension's folder

import type { followCompanions } from "#runtime/companions/follow.ts";
import type { Ledger } from "#runtime/host/guard/ledger.ts";
import { addPending, replacement } from "#runtime/host/guard/takeover.ts";
import type { Log } from "#runtime/host/log.ts";
import { listenForSignals } from "#runtime/host/signal/signals.ts";
import type { Startup } from "#runtime/host/state/session-types.ts";
import type { createSwapper } from "#runtime/host/swapper.ts";
import type { createLiveApi } from "#runtime/live-api.ts";
import type { createL10n } from "#runtime/live/extensions/l10n.ts";
import { isImageFile } from "#runtime/live/kept/views/icon-files.ts";

/** Starts listening. */
export function startWatching({
  startup: { options, replace },
  ledger,
  seen,
  companions,
  swapper,
  live,
  l10n,
  restartAll,
  log
}: {
  startup: Startup;
  ledger: Ledger;
  seen: string | undefined;
  companions: ReturnType<typeof followCompanions>;
  swapper: ReturnType<typeof createSwapper>;
  live: ReturnType<typeof createLiveApi>;
  l10n: ReturnType<typeof createL10n>;
  restartAll: () => void;
  log: Log;
}) {
  /** Starts or stops what the workspace or the plan now allows, then hands a renamed extension over. */
  async function settle() {
    await swapper.record([]);
    await companions.handOver();
  }

  async function followPlan() {
    await companions.reconcile();
    await settle();
  }

  const stopListening = listenForSignals({
    seen,
    onReconfigure(next) {
      Object.assign(options, next);
      live.operations.setMaxOperationMinutes(options.maxOperationMinutes);
      swapper.reconfigure();
    },
    onReplace(next, change) {
      const before = JSON.stringify(options);
      Object.assign(options, next);
      replace(
        addPending({
          ledger,
          change: replacement({
            change,
            isOptionsChanged: JSON.stringify(options) !== before
          })
        })
      );
    },
    log
  });
  const stopFollowing = companions.watch(followPlan);
  const stopWorkspace = companions.watchWorkspace(settle);
  const stopBundles = companions.watchBundles(swapper.recordUsers);
  const stopAssets = companions.watchAssets(files => {
    // What a tree shows is asked for again, for the icons' new content
    if (files.some(isImageFile)) {
      live.refreshTrees();
    }

    swapper.recordReaders(files);
  });
  // Strings are already on screen, so a changed translation starts every entrypoint anew
  const stopTranslations = l10n?.watch(restartAll);

  /** Stops all of it. */
  return function stopWatching() {
    const last = stopListening();
    stopFollowing();
    stopWorkspace();
    stopBundles();
    stopAssets();
    stopTranslations?.();
    return last;
  };
}
