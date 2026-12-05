// Edits of vscode-svelte's own sources while it develops an extension: the loader's runtime, and `vscode-dev`. Each
// edit is of this repository, and the file's bytes are put back whatever happens
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { COMMAND } from "#matrix/fixtures/ids.ts";
import { until } from "#matrix/lib/wait.ts";

import type { Case, Context } from "./context.ts";
import { run } from "./host/shared.ts";
import { HOVER } from "./reads.ts";

const REPOSITORY = path.resolve(import.meta.dirname, "..", "..", "..");
const BUILD_PATIENCE_MILLISECONDS = 180_000;

/** Runs `check` while the repository's `file` ends with `added`. */
async function whileAppended({ file, added, check }: { file: string; added: string; check: () => Promise<void> }) {
  const target = path.join(REPOSITORY, file);
  const original = await readFile(target);
  await writeFile(target, Buffer.concat([original, Buffer.from(added)]));
  try {
    await check();
  } finally {
    await writeFile(target, original);
  }
}

/** A loader module edit, seen by the global it sets once the module is required anew. */
function runtimeModule({ change, file }: { change: string; file: string }) {
  const marker = path.basename(file, ".cjs");
  return {
    change,
    isRestartingAll: true,
    run: context =>
      whileAppended({
        file,
        added: `\nglobalThis["matrix-${marker}"] = "applied";\n`,
        async check() {
          await context.host({
            code: `return globalThis["matrix-${marker}"]`,
            expected: "applied"
          });
        }
      })
  } satisfies Case;
}

/** An entrypoint of the swap case's own, answering `version`. */
function swapEntry(version: string) {
  return `import { defineCommand } from "vscode-svelte/entrypoint";

export default defineCommand({ command: "${COMMAND.ADDED}", callback: () => "${version}" });
`;
}

/**
 * Runtime modules edited while their entrypoints stay running, which the next edit shows the new code took over: it
 * stops what the old code started.
 */
async function takenOver(context: Context) {
  const name = "entrypoints/runtime-swap.ts";
  async function answers(version: string) {
    await context.fixture.write({
      name,
      text: swapEntry(version)
    });
    await context.host({
      code: run(COMMAND.ADDED),
      expected: version
    });
  }

  await answers("before-the-swap");
  for (const file of ["src/runtime/host/session.cjs", "src/runtime/relay/relay.cjs"]) {
    const marker = `matrix-${path.basename(file, ".cjs")}`;
    await whileAppended({
      file,
      added: `\nglobalThis["${marker}"] = "applied";\n`,
      async check() {
        await context.host({
          code: `return globalThis["${marker}"]`,
          expected: "applied"
        });
      }
    });
  }
  await answers("after-the-swap");
  await context.fixture.remove(name);
}

async function rebuilt(context: Context) {
  await until({
    read: async () => context.said(),
    isMet: text => text.includes("Building vscode-dev anew"),
    patience: BUILD_PATIENCE_MILLISECONDS
  });
  const name = "entrypoints/hover.ts";
  // Whichever version the cases before left, so this one also holds alone
  const hover = await context.fixture.read(name);
  await context.fixture.write({
    name,
    text: hover.replace(/hover-v\d+/u, "hover-v9")
  });
  await context.fixture.set({
    path: ["contributes", "commands", 2, "title"],
    value: "Served-by-the-new-dev"
  });
  await context.host({
    code: HOVER,
    expected: "hover-v9"
  });
  await until({
    read: () =>
      context.ask(`return JSON.stringify(vscode.extensions.all.map(found => found.packageJSON.contributes?.commands))`),
    isMet: seen => String(seen).includes("Served-by-the-new-dev"),
    patience: BUILD_PATIENCE_MILLISECONDS
  });
}

export const frameworkCases: Case[] = [
  runtimeModule({
    change: "loader runtime: a module without state (entrypoints/)",
    file: "src/runtime/entrypoints/lifecycle.cjs"
  }),
  runtimeModule({
    change: "loader runtime: a module that holds what is on screen (live/)",
    file: "src/runtime/live/views.cjs"
  }),
  {
    change: "loader runtime: modules taken over under the running entrypoints (host/, relay/)",
    run: takenOver
  },
  {
    change: "loader runtime: its bootstrap waits for a reload",
    run: context =>
      whileAppended({
        file: "src/runtime/loader.cjs",
        added: "\n// the hot swap matrix touched this\n",
        async check() {
          await until({
            read: async () => context.said(),
            isMet: text => text.includes("the changed loader bootstrap")
          });
        }
      })
  },
  {
    change: "vscode-dev sources",
    run: context =>
      whileAppended({
        file: "tooling/crates/vscode-dev/src/main.rs",
        added: "\n// the hot swap matrix touched this\n",
        check: () => rebuilt(context)
      })
  }
];
