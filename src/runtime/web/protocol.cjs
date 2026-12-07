// @ts-check
// What the web extension host and the dev bridge say to each other over HTTP: the one place both read it from
"use strict";

/** The paths below the bridge's secret one. */
const ROUTE = Object.freeze({
  HELLO: "hello",
  NEXT: "next",
  APPLIED: "applied",
  MODULE: "module",
  DEPENDENCY: "dependency",
  RUNTIME: "runtime",
  /** The plan of the companions, empty when there is none. */
  PLAN: "plan",
  /** The profile's list of installed extensions: read by GET, replaced by POST. */
  LIST: "list",
  /** Sets the change time of the theme files named by the POST body. */
  TOUCH: "touch"
});

/** The parameters of the routes' query strings. */
const QUERY = Object.freeze({
  EPOCH: "epoch",
  PLAN: "plan",
  ID: "id",
  URL: "url"
});

/** The method of a request that sends something; the rest are GETs. */
const POST = "POST";

/** The `type` of what `next` answers. */
const EVENT = Object.freeze({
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

/**
 * @typedef {object} Hello What the bridge says of itself
 * @property {number} epoch Differs after each start of the server
 * @property {string} root The extension folder, with `/`
 * @property {{ name: string, file: string }[]} entrypoints The host entrypoints, files with `/`
 * @property {string} swapMessage As the desktop loader takes it
 * @property {string} originGlobal The name host modules read `origin` by
 * @property {string} origin Where the webviews are served
 */
/**
 * @typedef {object} BridgeEvent
 * @property {typeof EVENT[keyof typeof EVENT]} type What happened
 * @property {number} epoch The server's start this is of
 * @property {string[]} ids The edited modules
 * @property {Hello["entrypoints"]} entrypoints The entrypoints now
 */
/** @typedef {{ code: string } | { error: string }} CodeAnswer */

/**
 * What the bridge puts around each `await` of a host module, `resume(pause(), await value)`, so the scope of the code
 * that awaits holds after it: a web worker has no `async_hooks`.
 */
const AWAIT_HOOKS = Object.freeze({
  PAUSE: "__vscode_svelte_pause__",
  RESUME: "__vscode_svelte_resume__"
});

/** The multiplier of the plan's hash. */
const HASH_MULTIPLIER = 31;

/**
 * What stands for a plan's text in a request, so the bridge answers a host that holds another plan with the plan event
 * whether or not an earlier answer, lost with a host that stopped, carried it.
 * @param {string} text
 */
function planKey(text) {
  let hash = 0;
  for (let index = 0; index < text.length; index++) {
    hash = (Math.imul(hash, HASH_MULTIPLIER) + text.charCodeAt(index)) | 0;
  }

  return `${text.length}.${hash}`;
}

module.exports = {
  planKey,
  AWAIT_HOOKS,
  ROUTE,
  QUERY,
  POST,
  EVENT
};
