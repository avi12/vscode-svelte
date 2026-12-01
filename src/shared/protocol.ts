/**
 * The name by which the host modules read where their webviews are served: the installed loader defines it for each
 * extension, so it must match the identifier in `webview.ts`.
 */
export const DEV_ORIGIN_GLOBAL = "vscodeSvelteDevOrigin";

/** The key of the message the installed loader posts to every re-resolved webview after a host swap. */
export const HOST_SWAP_MESSAGE = "vscodeSvelteHostSwap";

/**
 * The key of the message a development page posts to have the host load it again: VS Code leaves a webview that reloads
 * itself blank.
 */
export const PAGE_RELOAD_MESSAGE = "vscodeSvelteReload";

/** Starts the comment the host appends to a webview's HTML, which makes VS Code load the same page again. */
export const PAGE_RELOAD_MARKER = "<!--vscode-svelte-reload ";

/** The module of the development server that each development page runs to reload through the host. */
export const DEV_RELOAD_PATH = "/@vscode-svelte/reload";

/**
 * The file, beside the installed extension's entry, by which `dev` asks the loader to start its host modules anew.
 * Must match the loader runtime.
 */
export const SIGNAL_FILE = "vscode-svelte.signal";

/** What `dev` asks of the loader. Never a reload of the window or a restart of the extension host. */
export const SIGNAL = { RECONFIGURE: "reconfigure" } as const;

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
