// @ts-check
// What the web extension host and the dev bridge say to each other over HTTP: the one place both read it from
"use strict";

/** The paths below the bridge's secret one. */
const ROUTE = Object.freeze({
  HELLO: "hello",
  NEXT: "next",
  APPLIED: "applied",
  MODULE: "module",
  DEPENDENCY: "dependency"
});

/** The `type` of what `next` answers. */
const EVENT = Object.freeze({
  /** Nothing changed while the request was held; ask again. */
  IDLE: "idle",
  UPDATE: "update",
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

module.exports = {
  ROUTE,
  EVENT
};
