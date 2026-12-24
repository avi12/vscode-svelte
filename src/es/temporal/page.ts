import { install as installShim } from "temporal-polyfill/full/shim";

/**
 * Adds `Temporal` (ES2027) to a page whose engine lacks it, with everything that belongs to it: `Intl.DateTimeFormat`
 * takes its objects and `Date.prototype.toTemporalInstant` is there. A page shares its globals with nobody, so they may
 * be replaced. An `import()` would save a newer engine the file, but then the page starts after its `load` event, and
 * misses what the extension posted until that.
 */
export function install() {
  const isNative = "Temporal" in globalThis;
  if (!isNative) {
    installShim();
  }
}
