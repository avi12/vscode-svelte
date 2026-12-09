// The types the generations share: what they use of VS Code, and what they hold of each running entrypoint

import type { ExtensionContext as vscodeExtensionContext, Memento } from "vscode";

import type { Handles } from "#runtime/live/handles/registry.ts";

import type { Entrypoint } from "../../../entrypoint/define.ts";
import type { OperationInfo } from "./operation-step.ts";
import type { Phase } from "./states.ts";

/** What the loader uses of VS Code's extension context; an entrypoint gets the whole context VS Code passed. */
export type ExtensionContext = Pick<vscodeExtensionContext, "subscriptions"> & {
  workspaceState?: Memento;
};
/** What a generation needs of the live API. */
export interface LiveGenerations {
  /** The live `vscode` module. */
  api: any;
  /** VS Code's own `extensions`. */
  extensions?: any;
  /** The context with its event subscriptions tracked, and its own `subscriptions`. */
  wrapContext: (parts: {
    context: ExtensionContext;
    subscriptions: ExtensionContext["subscriptions"];
  }) => ExtensionContext;
  /** Runs `task`, attributing what it registers to the entrypoint `scope`. */
  runInScope: <T>(parts: { scope: string; task: () => T }) => T;
  /** Disposes what the entrypoint registered; returns what that threw. */
  disposeGeneration: (scope: string) => unknown[];
  /** A running generation is about to give way to the next. */
  beginSwap?: () => void;
  /**
   * Ends what no
   * `subscriptions` holds.
   */
  handles?: Pick<Handles, "release" | "releaseFile"> & {
    endOperation?: (operation: OperationInfo) => void;
  };
  /** Moves the open views and editors to the new providers; returns the failures. */
  adoptViews: () => Promise<unknown[]>;
}
/** One running entrypoint. */
export interface Running {
  /** Its entry module. */
  file: string;
  /** Which one it is. */
  generation: number;
  /** Its module's exports. */
  exported: unknown;
  /** What it exports by default, once validated. */
  definition: Entrypoint | undefined;
  /** Its own `context.subscriptions`. */
  subscriptions: ExtensionContext["subscriptions"];
  /**
   * Where it is in its life; one an earlier version of the runtime
   * started is given `running` when taken over.
   */
  phase?: Phase | undefined;
  /** What its `activate` returned. */
  returned: unknown;
  /** Its operations that have not settled. */
  operations?: OperationInfo[] | undefined;
  /** Whether its `deactivate` waits for the last operation to settle. */
  isDeactivateDeferred?: boolean | undefined;
}

/** What a later session's generations take over. */
export interface GenerationsState {
  /** The entrypoints, by name. */
  running: Map<string, Running>;
  /** What was said about the manifest already, so an unchanged problem is said once. */
  reported: Set<string>;
}
