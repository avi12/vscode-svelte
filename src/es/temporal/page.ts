/**
 * Adds `Temporal` (ES2027) to a page whose engine lacks it, with everything that belongs to it: `Intl.DateTimeFormat`
 * takes its objects and `Date.prototype.toTemporalInstant` is there. A page shares its globals with nobody, so they may
 * be replaced. An engine that has `Temporal` loads nothing.
 */
export async function install() {
  const isNative = "Temporal" in globalThis;
  if (isNative) {
    return;
  }

  const shim = await import("temporal-polyfill/full/shim");
  shim.install();
}
