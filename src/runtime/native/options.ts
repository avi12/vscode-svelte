// What the installer writes into the extension's entry, and what a runner of the host modules is started with

import type { Log } from "#runtime/host/log.ts";
/** The editor API's specifier: VS Code answers it per extension, so it never resolves on disk. */
import type { Handles } from "#runtime/live/handles/registry.ts";

export const VSCODE_SPECIFIER = "vscode";
/** A {@link LoaderOptions.pluginConfig} that has every module compiled, though no config has plugins. */
export const NO_PLUGIN_CONFIG = "";

/** What the installer writes into the extension's entry. */
export interface LoaderOptions {
  /** The extension folder. */
  root: string;
  /** vscode-svelte's folder, whose dependencies the runner imports. */
  packageFolder: string;
  /** The entrypoints folder, relative to the extension folder. */
  entrypointsFolder: string;
  /** A webview page's entry file in its entrypoint folder. */
  pageEntry: string;
  /** Whether `@/` imports resolve from the extension folder. */
  rootAlias: boolean;
  /** The host Vite config's aliases, each to an absolute path. */
  aliases?: readonly (readonly [string, string])[];
  /**
   * The host Vite config's `define`, each name with the
   * expression that replaces it.
   */
  defines?: readonly (readonly [string, string])[];
  /** The host Vite config, when it has plugins, which then run over each host module; or {@link NO_PLUGIN_CONFIG}. */
  pluginConfig?: string;
  /** Whether the extension's code gets the JavaScript its engine lacks; left out, it does. */
  polyfills?: boolean;
  /** How long an operation of a swapped-out generation may run, in minutes. */
  maxOperationMinutes?: number;
  /** Passed on to the live API. */
  swapMessage: string;
  /** The name the host modules read `origin` by. */
  originGlobal: string;
  /** Where the webviews are served. */
  origin: string;
  /** The `vscode-hot` executable that serves the host modules. */
  serverBinary: string;
  /** The `vscode-relay` executable that owns their web requests. */
  relayBinary?: string;
}

/** What a runner is started with. */
export interface RunnerParts {
  /** What the installer wrote. */
  options: LoaderOptions;
  /** What host modules get for `import ... from "vscode"`. */
  api: unknown;
  /** What host modules' bare `fetch` is. */
  fetch?: typeof globalThis.fetch;
  /** Notes their timers. */
  handles?: Handles;
  /** Writes to the output channel. */
  log: Log;
  /**
   * Called with the module ids an edit touched; resolves once
   * they are applied.
   */
  onEdited: (ids: string[]) => Promise<void>;
  /** Called when this runner's configuration is out of date. */
  onReconfigured: () => void;
}
