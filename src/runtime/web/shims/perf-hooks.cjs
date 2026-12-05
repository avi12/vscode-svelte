// @ts-check
// A web worker's `performance` is a global
"use strict";

module.exports = { performance: globalThis.performance };
