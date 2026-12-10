// A web worker has no files. The runtime reads them only where it copes with finding none

/** No file exists here. */
export function existsSync() {
  return false;
}

/** No folder holds anything here. */
export function readdirSync() {
  return [];
}

/** Throws, since the web host has no file system. */
export function readFileSync(): never {
  throw new Error("A web worker has no file system");
}
/** Does nothing, since the web host cannot watch files. */
export function watchFile() {}
/** Does nothing, since nothing is watched in the web host. */
export function unwatchFile() {}
