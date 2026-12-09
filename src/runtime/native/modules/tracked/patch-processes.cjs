// @ts-check
// A child process started while an explicit operation runs (`withProgress`, detached work) ends with the operation. One
// started anywhere else stays untracked, so it outlives a swap and its code, as a language server or a debug adapter's
// process does
"use strict";
const childProcess = require("node:child_process");
const { currentInvocation } = require("../../../live/invocations.cjs");
const { note } = require("./note-handle.cjs");

/** @typedef {import("./process-handles.cjs").OwnerOf} OwnerOf */
/** @typedef {import("./process-handles.cjs").Patch} Patch */

/** @param {{ patch: Patch, ownerOf: OwnerOf }} parts */
function patchProcesses({ patch, ownerOf }) {
  for (const name of ["spawn", "exec", "execFile", "fork"]) {
    patch({
      target: childProcess,
      name,
      around({ original, self, args, patched }) {
        const child = original.apply(self, args);
        if (!currentInvocation()?.isOperation) {
          return child;
        }

        const owner = ownerOf({
          isFrequent: false,
          below: patched
        });
        if (owner) {
          child.once("close", () => owner.forget(child));
          note({
            owner,
            handle: child,
            end: () => child.kill()
          });
        }

        return child;
      }
    });
  }
}

module.exports = { patchProcesses };
