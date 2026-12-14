// Detached work and held resources over hot swaps: the loop of an old version runs on while the new one is live, finds
// it by name and takes its resource; the bound on it is an option that applies without a restart of the window; and a
// module nothing imports restarts nothing
import { setTimeout as delay } from "node:timers/promises";

import * as z from "zod";

import type { Case, Context } from "#matrix/cases/context.ts";
import { edit, run } from "#matrix/cases/host/shared.ts";
import { until } from "#matrix/lib/wait.ts";
import { AbortCause } from "#shared/native/operations/types.ts";

const START = "hot.detached.start";
const STOP = "hot.detached.stop";
const ENTRY = "entrypoints/detached.ts";
const LOOP = "hot-loop";
const ORPHAN = "utils/orphan.ts";
const CONFIG = "vscode-svelte.config.ts";
const TICK_MS = 50;
/** A bound short enough to run out within the case, in minutes. */
const SHORT_BOUND_MINUTES = 0.05;
/** How long an edit that should do nothing is given to do something. */
const QUIET_MS = 2000;

const SOURCE = `import { commands } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";
import { Continuity, holdResource, operations, runDetached } from "vscode-svelte/native";

declare global {
  var hotDetached:
    | { runs: number; ticks: number; version: string; loop: string; found: string; taken: boolean[]; aborted: string }
    | undefined;
}

const VERSION = "detached-v1";

export default defineBackground({
  async activate({ subscriptions }) {
    const state = (globalThis.hotDetached ??= {
      runs: 0, ticks: 0, version: "", loop: "", found: "", taken: [], aborted: ""
    });
    state.runs += 1;
    state.version = VERSION;
    state.found = operations.running("${LOOP}") ? VERSION : "";
    subscriptions.push(
      commands.registerCommand("${START}", () => {
        state.aborted = "";
        runDetached({
          name: "${LOOP}",
          async task({ signal }) {
            signal.addEventListener("abort", () => (state.aborted = String(signal.reason)));
            while (!signal.aborted) {
              state.ticks += 1;
              state.loop = VERSION;
              await new Promise(resolve => setTimeout(resolve, ${TICK_MS}));
            }
          }
        });
      }),
      commands.registerCommand("${STOP}", () => operations.running("${LOOP}")?.cancel())
    );
    const held = await holdResource({
      name: "hot-resource",
      continuity: Continuity.KEEP,
      isResource: (value: unknown): value is Date => value instanceof Date,
      open: () => new Date(),
      close: () => undefined
    });
    state.taken.push(held.isTaken);
  }
});
`;

const stateSchema = z.object({
  runs: z.number(),
  ticks: z.number(),
  version: z.string(),
  loop: z.string(),
  found: z.string(),
  taken: z.array(z.boolean()),
  aborted: z.string()
});

async function state(context: Context) {
  return stateSchema.parse(await context.ask(`return globalThis.hotDetached`));
}

function reaches({ context, isMet }: { context: Context; isMet: (seen: z.infer<typeof stateSchema>) => boolean }) {
  return until({
    read: () => state(context),
    isMet
  });
}

async function startLoop(context: Context) {
  const { ticks } = await state(context);
  await context.ask(run(START));
  await reaches({
    context,
    isMet: seen => seen.ticks > ticks
  });
}

export const operationCases: Case[] = [
  {
    change: "inflight-detached: a detached loop and a held resource over an edit of the module that made them",
    async run(context) {
      await context.fixture.write({
        name: ENTRY,
        text: SOURCE
      });
      await context.host({
        code: `return globalThis.hotDetached?.taken.length > 0 ? "ready" : "not yet"`,
        expected: "ready"
      });
      await startLoop(context);
      const hostPid = await context.ask("return process.pid");
      await edit({
        context,
        name: ENTRY,
        from: "detached-v1",
        to: "detached-v2"
      });
      const swapped = await reaches({
        context,
        isMet: seen => seen.version === "detached-v2" && seen.taken.at(-1) === true
      });
      if (swapped.found !== "detached-v2") {
        throw new Error("the new code did not find the running loop");
      }

      const later = await reaches({
        context,
        isMet: seen => seen.ticks > swapped.ticks
      });
      if (later.loop !== "detached-v1" || later.aborted) {
        throw new Error(`the old loop did not run on: ${JSON.stringify(later)}`);
      }

      await context.ask(run(STOP));
      await reaches({
        context,
        isMet: seen => seen.aborted === AbortCause.USER
      });
      await context.host({
        code: "return process.pid",
        expected: String(hostPid)
      });
    }
  },
  {
    change: "inflight-bound: maxOperationMinutes edited while running cuts off what a swap left running",
    isRestartingAll: true,
    async run(context) {
      const config = await context.fixture.read(CONFIG);
      const { runs } = await state(context);
      const hostPid = await context.ask("return process.pid");
      await edit({
        context,
        name: CONFIG,
        from: "defineConfig({",
        to: `defineConfig({ maxOperationMinutes: ${SHORT_BOUND_MINUTES},`
      });
      try {
        await reaches({
          context,
          isMet: seen => seen.runs > runs
        });
        await startLoop(context);
        await edit({
          context,
          name: ENTRY,
          from: "detached-v2",
          to: "detached-v3"
        });
        await reaches({
          context,
          isMet: seen => seen.aborted === AbortCause.MAX_HOLD
        });
        await until({
          read: async () => context.said(),
          isMet: said => said.includes(`Cut off: "${LOOP}"`)
        });
        await context.host({
          code: "return process.pid",
          expected: String(hostPid)
        });
      } finally {
        const { runs: bounded } = await state(context);
        await context.fixture.write({
          name: CONFIG,
          text: config
        });
        // The restart the restored config asks for is over before the next case counts runs
        await reaches({
          context,
          isMet: seen => seen.runs > bounded
        });
      }
    }
  },
  {
    change: "a module no entrypoint imports: an edit of it restarts nothing",
    async run(context) {
      await context.fixture.write({
        name: ORPHAN,
        text: `export const ORPHAN = "orphan-v1";\n`
      });
      await delay(QUIET_MS);
      const { runs } = await state(context);
      await edit({
        context,
        name: ORPHAN,
        from: "orphan-v1",
        to: "orphan-v2"
      });
      await delay(QUIET_MS);
      const after = await state(context);
      if (after.runs !== runs) {
        throw new Error("an edit of a module nothing imports restarted an entrypoint");
      }

      await context.fixture.remove(ENTRY);
      await context.fixture.remove(ORPHAN);
    }
  }
];
