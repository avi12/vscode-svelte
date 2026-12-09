// `vscode-dev compile runtime`: writes, beside the runtime's `.ts` modules of a vscode-svelte folder, the `.cjs` files
// that Node can require where it refuses to strip types
import { spawnSync } from "node:child_process";

import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { FRAMEWORK_FOLDER_ENV } from "#shared/protocol.ts";

/** Compiles the runtime of the vscode-svelte in `folder`, or with `isClean` removes what that wrote. */
export function compileRuntime({ folder, isClean = false }: { folder: string; isClean?: boolean }) {
  const { status, stderr } = spawnSync(
    ensureServerBinary({
      name: Binary.DEV
    }),
    ["compile", "runtime", ...(isClean ? ["--clean"] : [])],
    {
      cwd: folder,
      encoding: "utf8",
      env: {
        ...process.env,
        [FRAMEWORK_FOLDER_ENV]: folder
      }
    }
  );
  if (status !== 0) {
    throw new Error(`vscode-dev compile runtime failed: ${stderr}`);
  }
}
