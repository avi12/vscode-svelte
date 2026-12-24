// Tells the project's own files from the ids of modules. Vite resolves links, and the extension folder may be opened by
// one: a junction on Windows, `/tmp` on macOS
import { realpathSync } from "node:fs";
import path from "node:path";

/** A module's file from the extension folder, `/`-separated, as `../../lib/x.ts` or absolute for one outside it. */
export function projectFile({ root, id }: { root: string; id: string }) {
  // A query asks for another form of the same file
  const [file = id] = id.split("?");
  return path.relative(realpathSync.native(root), file).replaceAll("\\", "/");
}

/** Whether a file, as {@link projectFile} has it, is in the extension folder. */
export function isInProject(file: string) {
  return !file.startsWith("../") && !path.isAbsolute(file);
}
