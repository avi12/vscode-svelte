// The matrix's eyes in the extension host, through the probe extension it installs beside the one under test
import { readFile } from "node:fs/promises";

import * as z from "zod";

const answerSchema = z.object({ value: z.unknown().optional() });
const ASK_MILLISECONDS = 15_000;

/** The names the probe and the matrix share. Must match `probe/extension.cjs`. */
export const PROBE = {
  PORT_FILE_VARIABLE: "HOT_MATRIX_PORT_FILE",
  TOKEN_VARIABLE: "HOT_MATRIX_TOKEN",
  TOKEN_HEADER: "x-hot-matrix-token"
} as const;

/** Runs `code`, an async function body with `vscode` and `require`, in the extension host. */
export function probe({ portFile, token }: { portFile: string; token: string }) {
  return async function ask(code: string) {
    const port = await readFile(portFile, "utf8");
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: {
        [PROBE.TOKEN_HEADER]: token
      },
      body: code,
      signal: AbortSignal.timeout(ASK_MILLISECONDS)
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(text.split("\n", 1).join(""));
    }

    return answerSchema.parse(JSON.parse(text)).value;
  };
}

export type Ask = ReturnType<typeof probe>;
