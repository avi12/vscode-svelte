// The Node builtins a web worker answers: those a package does faithfully with nothing of Node under it. The one list,
// which `build`, the dev bridge's bundles and the web runner read

/** Each builtin without its `node:` prefix, with the package or module that answers it. */
export const WEB_BUILTINS = Object.freeze({
  // The runtime's own: a scope that holds for the synchronous part of what runs in it
  ["async_hooks"]: "#runtime/web/shims/async-hooks.ts",
  // Node's own `events` and POSIX `path`, written for a worker
  events: "#runtime/web/shims/node-events.ts",
  path: "#runtime/web/shims/node-path.ts",
  "path/posix": "#runtime/web/shims/node-path.ts"
});
