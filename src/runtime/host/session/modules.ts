// What a session loads only when it uses it, so it is the version on disk after a change

import type * as discoverTypes from "#runtime/entrypoints/discover.ts";
import type * as nativeRunnerTypes from "#runtime/native/native-runner.ts";

/** What finds the entrypoints. */
export function discoverModule() {
  const found: typeof discoverTypes = require("#runtime/entrypoints/discover.ts");
  return found;
}

/** What runs the host modules. */
export function nativeRunnerModule() {
  const found: typeof nativeRunnerTypes = require("#runtime/native/native-runner.ts");
  return found;
}
