// The files a module reads with `fs` are told to the graph, which runs the module again when one is edited

import fileSystem from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { OwnerOf } from "#runtime/native/modules/tracked/process-handles.ts";
import type { Patch } from "#runtime/native/modules/tracked/process-handles.ts";

/** The file a path argument names; nothing for a descriptor or a path that is not a file. */
function fileOf(argument: unknown) {
  if (typeof argument === "string") {
    return path.resolve(argument);
  }

  return argument instanceof URL && argument.protocol === "file:" ? fileURLToPath(argument) : undefined;
}

/** Tells the owner of each read of a file, which a module's code makes. */
export function patchReads({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
  for (const target of [fileSystem, fileSystem.promises]) {
    for (const name of ["readFileSync", "readFile"]) {
      patch({
        target,
        name,
        around({ original, self, args, patched }) {
          const file = fileOf(args[0]);
          if (file !== undefined) {
            ownerOf({
              isFrequent: true,
              below: patched
            })?.read?.(file);
          }

          return original.apply(self, args);
        }
      });
    }
  }
}
