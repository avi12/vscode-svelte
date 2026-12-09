// `vscode-svelte/web/parity`: the web APIs a webview lacks or blocks, installed on a page's globals where asked
import { installClipboard } from "./dom/clipboard.ts";
import type { ClipboardMode } from "./dom/clipboard.ts";
import { installColorScheme } from "./dom/color-scheme.ts";
import type { MatchMediaScope } from "./dom/color-scheme.ts";
import { installConfirmAsync } from "./dom/confirm.ts";
import { installRelayFetch } from "./dom/fetch.ts";
import { installLanguage } from "./dom/language.ts";
import { installOpen } from "./dom/open.ts";
import type { OpenScope } from "./dom/open.ts";
import { installWindowState } from "./dom/window-state.ts";
import type { FocusScope } from "./dom/window-state.ts";
import { installPickers } from "./files/pickers.ts";
import { combine } from "./install.ts";
import type { Uninstall } from "./install.ts";
import type { ParityPort } from "./port.ts";

/** The parity APIs, by the web API each puts on the page. */
export const ParityApi = {
  CLIPBOARD: "navigator.clipboard",
  OPEN: "window.open",
  PICKERS: "showOpenFilePicker",
  CONFIRM: "confirmAsync",
  LANGUAGE: "navigator.language",
  COLOR_SCHEME: "matchMedia",
  WINDOW_STATE: "document.hasFocus",
  RELAY_FETCH: "fetch"
} as const;

/** One of `ParityApi`'s values. */
export type ParityApi = (typeof ParityApi)[keyof typeof ParityApi];

/** The page's globals: `globalThis` in a webview. */
export type ParityScope = OpenScope &
  MatchMediaScope &
  FocusScope & {
    navigator: { clipboard?: Partial<Clipboard> };
    fetch: typeof fetch;
  };

/** The APIs of `installParity` that take options. */
export interface ParityOptions {
  clipboardMode?: ClipboardMode | undefined;
}

/**
 * Installs only the APIs asked for, each undoable; nothing is installed by default. Import the single `install*`
 * functions instead to keep the others out of a bundle.
 * @example
 * const uninstall = await installParity({ scope: globalThis, port, apis: [ParityApi.CLIPBOARD] });
 */
export async function installParity({
  scope,
  port,
  apis,
  options = {}
}: {
  scope: ParityScope;
  port: ParityPort;
  apis: readonly ParityApi[];
  options?: ParityOptions;
}) {
  const wanted = new Set(apis);
  const uninstalls: Uninstall[] = [];
  const sync: [ParityApi, () => Uninstall][] = [
    [
      ParityApi.CLIPBOARD,
      () =>
        installClipboard({
          navigator: scope.navigator,
          port,
          mode: options.clipboardMode
        })
    ],
    [
      ParityApi.OPEN,
      () =>
        installOpen({
          scope,
          port
        })
    ],
    [
      ParityApi.PICKERS,
      () =>
        installPickers({
          scope,
          port
        })
    ],
    [
      ParityApi.CONFIRM,
      () =>
        installConfirmAsync({
          scope,
          port
        })
    ],
    [
      ParityApi.RELAY_FETCH,
      () =>
        installRelayFetch({
          scope,
          port
        })
    ]
  ];
  const asynchronous: [ParityApi, () => Promise<Uninstall>][] = [
    [
      ParityApi.LANGUAGE,
      async () =>
        installLanguage({
          navigator: scope.navigator,
          port
        })
    ],
    [
      ParityApi.COLOR_SCHEME,
      async () =>
        installColorScheme({
          scope,
          port
        })
    ],
    [
      ParityApi.WINDOW_STATE,
      async () =>
        installWindowState({
          scope,
          port
        })
    ]
  ];

  try {
    for (const [api, install] of sync) {
      if (wanted.has(api)) {
        uninstalls.push(install());
      }
    }

    for (const [api, install] of asynchronous) {
      if (wanted.has(api)) {
        uninstalls.push(await install());
      }
    }
  } catch (error) {
    combine(uninstalls)();
    throw error;
  }

  return combine(uninstalls);
}
