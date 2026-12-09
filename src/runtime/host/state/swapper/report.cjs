// @ts-check
// How the swapper words what a batch did and how long it took
"use strict";
const path = require("node:path");
const { performance } = require("node:perf_hooks");

/** @typedef {import("../../module-graph.cjs").HostModule} HostModule */

/**
 * E.g. `2 modules (lib/a.ts, lib/b.ts)`.
 * @param {{ root: string, modules: Set<HostModule> }} parts
 */
function describeModules({ root, modules }) {
  const files = [...modules].map(module => path.relative(root, module.file).split(path.sep).join("/")).sort();
  const noun = files.length === 1 ? "module" : "modules";
  return `${files.length} ${noun} (${files.join(", ")})`;
}

/** @param {number} startedAt */
function elapsedMilliseconds(startedAt) {
  return Math.round(performance.now() - startedAt);
}

module.exports = {
  describeModules,
  elapsedMilliseconds
};
