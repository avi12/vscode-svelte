// @ts-check
// A web worker has no files. The runtime reads them only where it copes with finding none
"use strict";

module.exports = {
  existsSync: () => false,
  readdirSync: () => [],
  readFileSync() {
    throw new Error("A web worker has no file system");
  },
  watchFile() {},
  unwatchFile() {}
};
