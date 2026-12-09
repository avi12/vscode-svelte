// A child process started while an explicit operation runs (`withProgress`, detached work) ends with the operation. One
// started anywhere else stays untracked, so it outlives a swap and its code, as a language server or a debug adapter's
// process does

import childProcess from "node:child_process";

import { currentInvocation } from "#runtime/live/invocations.ts";

import { note } from "./note-handle.ts";
import type { OwnerOf } from "./process-handles.ts";
import type { Patch } from "./process-handles.ts";

/**
 *
 */
export function patchProcesses({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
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
