// What the loader and the plugin sidecar say to each other over their IPC channel

/** One module for the plugins. */
interface Compile {
  /** Repeated by the answer. */
  requestId: number;
  /** The module as the server names it. */
  id: string;
  /** Its file's text. */
  source: string;
}
/** What the plugins made of a module. */
export interface Compiled {
  /** ESM JavaScript, or none for a file no plugin touched that is no script. */
  code: string | null;
  /** Whether the code is CSS, as it is of the pages' stylesheets. */
  isStylesheet?: boolean;
  /** The other files it was made from, as absolute paths. */
  inputs: string[];
  /** Why there is no code. */
  error?: string;
  /** Whether a plugin's hook of an edit took the change on itself. */
  isHandled?: boolean;
}
/** A custom event of `import.meta.hot`. */
export interface HotPayload {
  event: string;
  data?: unknown;
}
/** What the plugin sidecar sends to the extension host. */
export type SidecarMessage = (Compiled & { requestId: number }) | { isConfigChanged: true } | { hot: HotPayload };
/** What the extension host sends to the plugin sidecar. */
export type LoaderMessage = Compile | { hot: HotPayload } | { isClosing: true };
/** What the sidecar is started with. */
export interface SidecarParts {
  /** The extension folder, or the pages' for their compiler. */
  root: string;
  /** vscode-svelte's folder, whose Vite and lexer run. */
  packageFolder: string;
  /** The Vite config, where there is one. */
  configFile: string | undefined;
  /** Where the modules that are no file get one. */
  stubFolder: string;
}
