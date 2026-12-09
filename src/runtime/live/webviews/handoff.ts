// The webview views a loader leaves for the one that takes its place when the extension is renamed. VS Code disposes a
// view's webview with the registration that made it, so the old loader does not give its registrations up: it leaves
// them here, and the successor binds its own providers to them and resolves the open views again. A symbol every copy
// of the loader shares, as the extensions run in one host.

import type { WebviewViewProvider } from "vscode";

import type { KeptType } from "#runtime/live/surfaces/surfaces.ts";

const HANDOFF: unique symbol = Symbol.for("vscode-svelte.handoff");

type KeptViewType = KeptType<WebviewViewProvider>;

function shelf() {
  const shared: typeof globalThis & {
    [HANDOFF]?: { views: Map<string, KeptViewType> };
  } = globalThis;
  return (shared[HANDOFF] ??= {
    views: new Map()
  });
}

/** Leaves the kept view types, by view type, for the successor. */
export function leaveViews(views: Map<string, KeptViewType>) {
  for (const [viewType, kept] of views) {
    shelf().views.set(viewType, kept);
  }
}

/** Takes the kept type a predecessor left for `viewType`; it is handed over once. */
export function takeView(viewType: string) {
  const { views } = shelf();
  const kept = views.get(viewType);
  views.delete(viewType);
  return kept;
}
