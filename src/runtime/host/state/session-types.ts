// The shapes a session is started with and answers with; types only, so the session's own module holds its logic

import type { RestartRequest } from "#runtime/host/changes/plan.ts";
import type { Core } from "#runtime/host/core.ts";
import type { ExtensionContext } from "#runtime/host/generations.ts";
import type { LoaderOptions } from "#runtime/native/options.ts";
import type { ApiSlot } from "#runtime/swap/public-api.ts";

export type { Core };
/** What a signal says of a change of the runtime */
export interface Change {
  /** The changed ones, from the runtime's folder */
  modules: string[];
  /** Whether the host modules must start anew as well; what a signal sends before `restart` */
  isRestartNeeded?: boolean;
  /** The same, with its reason */
  restart?: RestartRequest;
}
/** What a session is started with. */
export interface Startup {
  /** As the installed entry or the last signal gave them */
  options: LoaderOptions;
  /** The one VS Code activated the extension with */
  context: ExtensionContext;
  /** Where the extension's `exports` live */
  exports: ApiSlot;
  /** Hands over to the session of the modules as they are on disk now */
  replace: (change: Change) => void;
  /** What the previous session left running */
  handed?: Core | undefined;
}
/** A running session, as the loader holds it. */
export interface Session {
  /** Writes to the output channel */
  log: (message: string) => void;
  /**
   * Ends this session's code, leaving running what the
   * change does not touch, which it returns
   */
  release: (change: Change) => Promise<Core | undefined>;
  /** Ends everything */
  stop: () => Promise<void>;
}
