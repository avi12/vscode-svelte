// Work in flight over hot swaps: a command streams a known file with fetch, writes it, and shows progress with a
// timer. Edits of an imported utility, of its own module and of an unrelated one land mid-stream; the bytes, the
// progress and the duration are the same as with no edit, and the next run takes the new code
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import * as z from "zod";

import type { Case, Context } from "#matrix/cases/context.ts";
import { STREAM, STREAM_PATH, streamChunk } from "#matrix/cases/server.ts";
import { until } from "#matrix/lib/wait.ts";

const COMMAND = "hot.inflight";
const OWNER = "entrypoints/inflight.ts";
const UTILITY = "utils/inflight-label.ts";
// A module of the case's own, so the versions later cases expect of the shared one stay
const UNRELATED = "utils/inflight-unrelated.ts";
const OUT = "inflight-out";
const TICK_MS = 100;
/** The longest the progress timer may go without ticking while the stream runs. */
const MAX_GAP_MS = 600;
const STREAM_MS = STREAM.CHUNKS * STREAM.INTERVAL_MS;
const SETTLE_MS = 400;
/** How many stream lengths a run may take before the case gives up on it. */
const PATIENCE_STREAMS = 4;
/** The fastest and slowest a run may be, in stream lengths: faster is cut short, slower was stalled. */
const FASTEST_STREAMS = 0.8;
const SLOWEST_STREAMS = 2.5;

const UTILITY_SOURCE = `export const LABEL = "label-v1";\n`;

const OWNER_SOURCE = `import { createWriteStream } from "node:fs";

import { commands, ProgressLocation, window } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { LABEL } from "@/utils/inflight-label.ts";

interface Run {
  label: string;
  owner: string;
  ticks: number[];
  bytes: number;
  startedAt: number;
  finishedAt: number;
  error: string;
}

declare global {
  var hotInflight: Run[] | undefined;
}

const OWNER = "owner-v1";

export default defineBackground({
  activate({ subscriptions }) {
    subscriptions.push(
      commands.registerCommand("${COMMAND}", (url: string, file: string) => {
        const run: Run = { label: LABEL, owner: OWNER, ticks: [], bytes: 0, startedAt: Date.now(), finishedAt: 0, error: "" };
        (globalThis.hotInflight ??= []).push(run);
        return window.withProgress({ location: ProgressLocation.Notification, title: "inflight " + LABEL }, async progress => {
          const timer = setInterval(() => {
            run.ticks.push(Date.now());
            progress.report({ message: run.bytes + " bytes" });
          }, ${TICK_MS});
          try {
            const response = await fetch(url);
            const sink = createWriteStream(file);
            const reader = response.body?.getReader();
            for (;;) {
              const chunk = await reader?.read();
              if (!chunk || chunk.done) {
                break;
              }

              run.bytes += chunk.value.byteLength;
              sink.write(chunk.value);
            }

            await new Promise(resolve => sink.end(resolve));
          } catch (error) {
            run.error = String(error);
          } finally {
            clearInterval(timer);
            run.finishedAt = Date.now();
          }
        });
      })
    );
  }
});
`;

const runSchema = z.object({
  label: z.string(),
  owner: z.string(),
  ticks: z.array(z.number()),
  bytes: z.number(),
  startedAt: z.number(),
  finishedAt: z.number(),
  error: z.string()
});

async function runs(context: Context) {
  return z.array(runSchema).parse(await context.ask(`return globalThis.hotInflight ?? []`));
}

function expectedHash() {
  const hash = createHash("sha256");
  for (let index = 0; index < STREAM.CHUNKS; index += 1) {
    hash.update(streamChunk(index));
  }

  return hash.digest("hex");
}

function start({ context, file }: { context: Context; file: string }) {
  const url = `${context.server.origin}${STREAM_PATH}`;
  return context.ask(
    `void vscode.commands.executeCommand("${COMMAND}", ${JSON.stringify(url)}, ${JSON.stringify(file)}); return "started"`
  );
}

async function finished({ context, index }: { context: Context; index: number }) {
  return until({
    read: () => runs(context),
    isMet: seen => (seen[index]?.finishedAt ?? 0) > 0,
    patience: STREAM_MS * PATIENCE_STREAMS
  });
}

/** Throws unless the run went as one with no edit would: the same bytes, no gap in its progress, its usual pace. */
function checkUninterrupted({ run, bytes }: { run: z.infer<typeof runSchema> | undefined; bytes: Buffer }) {
  if (createHash("sha256").update(bytes).digest("hex") !== expectedHash()) {
    throw new Error(`the streamed bytes differ from the server's (${bytes.byteLength} bytes)`);
  }

  if (!run || run.error) {
    throw new Error(`the download failed: ${run?.error}`);
  }

  const { ticks } = run;
  const gaps = ticks.slice(1).map((tick, index) => tick - (ticks[index] ?? tick));
  const widest = Math.max(0, ...gaps);
  if (widest > MAX_GAP_MS) {
    throw new Error(`the progress timer stopped for ${widest} ms (limit ${MAX_GAP_MS})`);
  }

  const took = run.finishedAt - run.startedAt;
  const isOffPace = took < STREAM_MS * FASTEST_STREAMS || took > STREAM_MS * SLOWEST_STREAMS;
  if (isOffPace) {
    throw new Error(`the download took ${took} ms for a ${STREAM_MS} ms stream`);
  }
}

/** How often what `dev` said, of both extensions, speaks of a reload. */
function reloadMentions(context: Context) {
  return context.said().match(/reload/giu)?.length ?? 0;
}

export const inflightCases: Case[] = [
  {
    change: "inflight-survives: a streamed download over edits of its utility, its module and an unrelated one",
    async run(context) {
      // What was said before this case, such as at the first install, is not of its swaps
      const reloadsBefore = reloadMentions(context);
      await context.fixture.write({
        name: UTILITY,
        text: UTILITY_SOURCE
      });
      await context.fixture.write({
        name: OWNER,
        text: OWNER_SOURCE
      });
      await context.fixture.write({
        name: UNRELATED,
        text: `export const UNRELATED = "unrelated-v1";
`
      });
      await context.host({
        code: `return (await vscode.commands.getCommands()).includes("${COMMAND}")`,
        expected: "true"
      });
      const file = path.join(context.fixture.root, OUT);
      const hostPid = await context.ask("return process.pid");
      await context.ask(`globalThis.hotInflightMarker = "same-host"; return "set"`);
      await start({
        context,
        file
      });
      await until({
        read: () => runs(context),
        isMet: seen => (seen[0]?.ticks.length ?? 0) >= 2 && (seen[0]?.bytes ?? 0) > 0,
        patience: STREAM_MS
      });

      // Mid-stream: the imported utility, the owning module, then a module that has nothing to do with it
      await context.fixture.edit({
        name: UTILITY,
        from: "label-v1",
        to: "label-v2"
      });
      await context.host({
        code: `return (await vscode.commands.getCommands()).includes("${COMMAND}")`,
        expected: "true"
      });
      await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
      await context.fixture.edit({
        name: OWNER,
        from: "owner-v1",
        to: "owner-v2"
      });
      await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
      await context.fixture.edit({
        name: UNRELATED,
        from: "unrelated-v1",
        to: "unrelated-v2"
      });

      const [first] = await finished({
        context,
        index: 0
      });
      checkUninterrupted({
        run: first,
        bytes: await readFile(file)
      });

      // The second run is the new code
      await start({
        context,
        file
      });
      const [, second] = await finished({
        context,
        index: 1
      });
      if (second?.label !== "label-v2" || second.owner !== "owner-v2") {
        throw new Error(`the second run used ${second?.label} / ${second?.owner}`);
      }

      if (context.server.hits(STREAM_PATH) !== 2) {
        throw new Error(`the server was asked ${context.server.hits(STREAM_PATH)} times, not twice`);
      }

      await context.host({
        code: `return process.pid + ":" + globalThis.hotInflightMarker`,
        expected: `${hostPid}:same-host`
      });
      await until({
        read: async () => context.said(),
        isMet: said => said.includes("Swapped; 1 operation still running")
      });

      if (reloadMentions(context) > reloadsBefore) {
        throw new Error("the dev log asks for a reload");
      }
    }
  }
];
