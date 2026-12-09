// A web worker has no files. The runtime reads them only where it copes with finding none

export const existsSync = () => false;
export const readdirSync = () => [];
/**
 *
 */
export function readFileSync(): never {
  throw new Error("A web worker has no file system");
}
/**
 *
 */
export function watchFile() {}
/**
 *
 */
export function unwatchFile() {}
