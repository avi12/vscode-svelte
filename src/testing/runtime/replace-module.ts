// Stands another version of a module in `require`'s cache, as a swap does
import { createRequire, Module } from "node:module";

const require = createRequire(import.meta.url);

/** Answers `require(file)` with its exports and `overrides`, until the returned function is called. */
export function replaceModule({ file, overrides }: { file: string; overrides: object }) {
  const original = require.cache[file];
  const loaded: object = require(file);
  const standIn = new Module(file);
  standIn.loaded = true;
  standIn.exports = {
    ...loaded,
    ...overrides
  };
  require.cache[file] = standIn;
  return () => {
    require.cache[file] = original;
  };
}
