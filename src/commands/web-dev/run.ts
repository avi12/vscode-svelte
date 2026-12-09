// `vscode-svelte web-bridge`, which `vscode-dev --web` keeps: it takes a line of the loader's options per sync on its input, serves the web
// extension host with the latest, and ends with that input
import { createInterface } from "node:readline";

import * as z from "zod";

import { startBridge } from "#commands/web-dev/bridge/bridge.ts";
import { stageSchema } from "#commands/web-dev/staged.ts";
import type * as runner from "#runtime/native/options.cjs";

/** What `vscode-dev` writes: the options of the dev task's answer, which wrote them from their one definition. */
export const lineSchema = z.object({
  options: z.custom<runner.LoaderOptions>(value => typeof value === "object" && value !== null),
  isRestartNeeded: z.boolean(),
  staged: stageSchema
});

/** Serves until the input ends. */
export async function serveWebBridge() {
  let bridge: Awaited<ReturnType<typeof startBridge>> | undefined;
  for await (const line of createInterface({ input: process.stdin })) {
    try {
      const { options, isRestartNeeded, staged } = lineSchema.parse(JSON.parse(line));
      if (bridge) {
        await bridge.update({
          next: options,
          isRestartNeeded,
          staged
        });
      } else {
        bridge = await startBridge({
          options,
          staged
        });
      }
    } catch (error) {
      // The next line tries again
      console.error(error instanceof Error ? error.message : error);
    }
  }
  await bridge?.close();
}
