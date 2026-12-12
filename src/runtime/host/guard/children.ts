// Node's `require` adds each module it loads to its importer's `children` and never takes it out, so a module required
// anew after its cache entry was deleted leaves the old copy, and everything that copy holds, alive for as long as
// the importer lives: the loader, which lives as long as the window, would keep every version of the runtime

/**
 * Drops from every loaded module's `children` each module that `require` no longer answers, so a replaced
 * version can be collected.
 *
 * @example
 * delete require.cache[file];
 * require(file);
 * forgetReplacedChildren();
 */
export function forgetReplacedChildren() {
  for (const loaded of Object.values(require.cache)) {
    // A module Node loaded as ECMAScript has no `children`
    if (!Array.isArray(loaded?.children)) {
      continue;
    }

    const current = loaded.children.filter(child => require.cache[child.id] === child);
    if (current.length !== loaded.children.length) {
      loaded.children = current;
    }
  }
}
