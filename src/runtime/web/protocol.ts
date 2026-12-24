// What the web extension host and the dev bridge say to each other over HTTP: the one place both read it from

/** The paths below the bridge's secret one. */
export const ROUTE = Object.freeze({
  HELLO: "hello",
  NEXT: "next",
  APPLIED: "applied",
  MODULE: "module",
  DEPENDENCY: "dependency",
  /** The project file a specifier that was computed as the module ran names. */
  RESOLVE: "resolve",
  RUNTIME: "runtime",
  /** The plan of the companions, empty when there is none. */
  PLAN: "plan",
  /** The profile's list of installed extensions: read by GET, replaced by POST. */
  LIST: "list",
  /** Sets the change time of the theme files named by the POST body. */
  TOUCH: "touch"
});

/** The parameters of the routes' query strings. */
export const QUERY = Object.freeze({
  EPOCH: "epoch",
  PLAN: "plan",
  ID: "id",
  URL: "url",
  SPECIFIER: "specifier",
  IMPORTER: "importer"
});

/** What stands between the specifier of an import declaration and its attributes as JSON, in a module's code. */
export const ATTRIBUTES_MARK = "\0with:";

/** The method of a request that sends something; the rest are GETs. */
export const POST = "POST";

/** The `type` of what `next` answers. */
export const EVENT = Object.freeze({
  /** Nothing changed while the request was held; ask again. */
  IDLE: "idle",
  UPDATE: "update",
  /** The companions' plan differs. */
  PLAN: "plan",
  /** Workers or servers the host modules run were bundled anew; `ids` names them. */
  BUNDLES: "bundles",
  /** Files the host modules may read from the extension's folder differ; `ids` names them. */
  ASSETS: "assets",
  /** The web runtime's own modules changed; `ids` names them from the runtime's folder. */
  RUNTIME: "runtime",
  /** The bridge started its server anew, so every module is stale. */
  RESET: "reset"
});

/** What the bridge says of itself */
export interface Hello {
  /** Differs after each start of the server */
  epoch: number;
  /** The extension folder, with `/` */
  root: string;
  /** The host entrypoints, files with `/` */
  entrypoints: {
    name: string;
    file: string;
  }[];
  /** As the desktop loader takes it */
  swapMessage: string;
  /** The name host modules read `origin` by */
  originGlobal: string;
  /** Where the webviews are served */
  origin: string;
  /** Whether the extension's code gets the JavaScript its engine lacks */
  polyfills: boolean;
}
/** An event that the bridge sends to the web host. */
export interface BridgeEvent {
  /** What happened */
  type: (typeof EVENT)[keyof typeof EVENT];
  /** The server's start this is of */
  epoch: number;
  /** The edited modules */
  ids: string[];
  /** The entrypoints now */
  entrypoints: Hello["entrypoints"];
}
/** The bridge's answer to a request for a module's code. */
export type CodeAnswer = { code: string } | { error: string };
/** A dependency with what it depends on, as the body of a function. */
export interface DependencyCode {
  code: string;
  /** Whether it is CommonJS: its default export is then what it assigned to `module.exports` */
  isCommonJs: boolean;
}
/** An import whose specifier was computed as the module ran. */
export interface ComputedImport {
  /** The specifier, as `./words/en.json` */
  specifier: string;
  /** The id of the importing module */
  importer: string;
}

/**
 * What the bridge puts around each `await` of a host module, `resume(pause(), await value)`, so the scope of the code
 * that awaits holds after it: a web worker has no `async_hooks`.
 */
export const AWAIT_HOOKS = Object.freeze({
  PAUSE: "__vscode_svelte_pause__",
  RESUME: "__vscode_svelte_resume__"
});

/** The multiplier of the plan's hash. */
const HASH_MULTIPLIER = 31;

/**
 * What stands for a plan's text in a request, so the bridge answers a host that holds another plan with the plan event
 * whether or not an earlier answer, lost with a host that stopped, carried it.
 */
export function planKey(text: string) {
  let hash = 0;
  for (let index = 0; index < text.length; index++) {
    hash = (Math.imul(hash, HASH_MULTIPLIER) + text.charCodeAt(index)) | 0;
  }

  return `${text.length}.${hash}`;
}
