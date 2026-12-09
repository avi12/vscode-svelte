/**
 * The name by which the host modules read where their webviews are served: the installed loader defines it for each
 * extension, so it must match the identifier in `webview.ts`.
 */
export const DEV_ORIGIN_GLOBAL = "vscodeSvelteDevOrigin";

/** The key of the message the installed loader posts to every re-resolved webview after a host swap. */
export const HOST_SWAP_MESSAGE = "vscodeSvelteHostSwap";

/** The `meta` of a development shell that holds the declared `csp`, and the key of the message that updates it. */
export const DECLARED_SOURCES_META = `${HOST_SWAP_MESSAGE}/csp`;

/**
 * The file, beside the installed extension's entry, by which `dev` asks the loader to start its host modules anew.
 * Must match the loader runtime.
 */
export const SIGNAL_FILE = "vscode-svelte.signal";

/** What `dev` asks of the loader. Never a reload of the window or a restart of the extension host. */
export const SIGNAL = {
  RECONFIGURE: "reconfigure",
  REPLACE: "replace"
} as const;

/** The folder, beside the installed extension's entry, that holds the copied loader runtime. */
export const RUNTIME_FOLDER = "vscode-svelte-runtime";

/** The folder, in the extension folder, of the entrypoints; also the webviews' Vite root. */
export const ENTRYPOINTS_FOLDER = "entrypoints";

/** Each page's entry module, in the page's folder in the entrypoints folder. */
export const PAGE_ENTRY = "main.ts";

/** The folder, in the extension folder, of the files served and built as they are. */
export const PUBLIC_FOLDER = "public";

/** The name of the page shell's `meta` element that holds the URL of the public files. */
export const PUBLIC_BASE_META = "vscode-svelte-public";

/** The folder, in the extension folder, that `vscode-svelte build` writes the pages to and the page shell loads. */
export const PAGES_OUT_FOLDER = "out/pages";

/** The environment variable that tells `vscode-dev` which Node runs its tasks; `node` on the path when unset. */
export const NODE_ENV = "VSCODE_SVELTE_NODE";

/** The environment variable that tells `vscode-dev` where this package is; where it was built from when unset. */
export const FRAMEWORK_FOLDER_ENV = "VSCODE_SVELTE_FOLDER";

/** The environment variable that names a `vscode-hot` binary built elsewhere. */
export const NATIVE_BINARY_ENV = "VSCODE_SVELTE_HOT";
