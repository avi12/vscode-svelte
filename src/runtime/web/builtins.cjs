// @ts-check
// The Node builtins a web worker answers: those a package does faithfully with nothing of Node under it. The one list,
// which `build`, the dev bridge's bundles and the web runner read
"use strict";

/** Each builtin without its `node:` prefix, with the package that answers it. */
const WEB_BUILTINS = Object.freeze({
  events: "events/",
  path: "pathe",
  "path/posix": "pathe"
});

module.exports = { WEB_BUILTINS };
