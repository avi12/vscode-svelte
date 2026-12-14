// Edits of vscode-svelte's own sources while it develops an extension: the loader's runtime, and `vscode-dev`. Each
// edit is of this repository, and the file's bytes are put back whatever happens
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { COMMAND } from "#matrix/fixtures/ids.ts";
import { until } from "#matrix/lib/wait.ts";

import type { Case, Context } from "./context.ts";
import { run } from "./host/shared.ts";
import { element, HOVER } from "./reads.ts";
import { inPage, openPage } from "./webview.ts";

const REPOSITORY = path.resolve(import.meta.dirname, "..", "..", "..");
const BUILD_PATIENCE_MILLISECONDS = 180_000;

/** Runs `check` while the repository's `file` is `change` of what it holds. */
async function whileEdited({
  file,
  change,
  check
}: {
  file: string;
  change: (text: string) => string;
  check: () => Promise<void>;
}) {
  const target = path.join(REPOSITORY, file);
  const original = await readFile(target);
  await writeFile(target, change(original.toString()));
  try {
    await check();
  } finally {
    await writeFile(target, original);
  }
}

/** Runs `check` while the repository's `file` ends with `added`. */
function whileAppended({ file, added, check }: { file: string; added: string; check: () => Promise<void> }) {
  return whileEdited({
    file,
    change: text => text + added,
    check
  });
}

/** Runs `check` while the repository's `file` holds `to` in place of `from`, which it must hold. */
function whileReplaced({
  file,
  from,
  to,
  check
}: {
  file: string;
  from: string;
  to: string;
  check: () => Promise<void>;
}) {
  return whileEdited({
    file,
    change(text) {
      if (!text.includes(from)) {
        throw new Error(`${file} does not hold ${from}`);
      }

      return text.replace(from, () => to);
    },
    check
  });
}

/** A loader module edit, seen by the global it sets once the module is required anew. */
function runtimeModule({ change, file }: { change: string; file: string }) {
  const marker = path.basename(file, ".ts");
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
  return `import { defineCommand } from "vscode-svelte/entrypoints";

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
  for (const file of ["src/runtime/host/session.ts", "src/runtime/relay/relay.ts", "src/runtime/swap/kernel.ts"]) {
    const marker = `matrix-${path.basename(file, ".ts")}`;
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

/**
 * A live module edited under an open view and a registered command: nothing restarts, the view keeps its page, and the
 * command VS Code registered before the edit runs the edited code.
 */
async function liveModuleTakenOver(context: Context) {
  await openPage(context);
  const marker = "matrix-perform";
  const from =
    "function perform({ registered: { scope, callback, thisArg }, run }: { registered: Registered; run: Run }) {";
  await whileReplaced({
    file: "src/runtime/live/kept/opened/command-runs.ts",
    from,
    to: `${from} globalThis["${marker}"] = run.command;`,
    async check() {
      await context.host({
        code: `await vscode.commands.executeCommand("${COMMAND.HELLO}"); return globalThis["${marker}"]`,
        expected: COMMAND.HELLO
      });
    }
  });
  await inPage({
    context,
    code: element("count"),
    expected: "3"
  });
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

/**
 * A runtime module written in TypeScript: `dev` compiles it into the installed copy, and an edit of it is swapped in
 * as one of any module is.
 */
async function typeScriptModule(context: Context) {
  const source = path.join(REPOSITORY, "src/runtime/entrypoints/matrix-probe.ts");
  function probe(version: string) {
    const text = `const version: string = "${version}";\nObject.assign(globalThis, { matrixProbe: version });\n`;
    return writeFile(source, text);
  }

  async function loads(version: string) {
    await probe(version);
    await whileAppended({
      file: "src/runtime/entrypoints/lifecycle.ts",
      added: `\nrequire("./matrix-probe.ts"); // ${version}\n`,
      async check() {
        await context.host({
          code: "return globalThis.matrixProbe",
          expected: version
        });
      }
    });
  }

  try {
    await loads("typescript-v1");
    await loads("typescript-v2");
  } finally {
    await rm(source, { force: true });
  }
}

export const frameworkCases: Case[] = [
  {
    change: "loader runtime: a new module, compiled into the installed copy and swapped in",
    isRestartingAll: true,
    run: typeScriptModule
  },
  runtimeModule({
    change: "loader runtime: a module without state (entrypoints/)",
    file: "src/runtime/entrypoints/lifecycle.ts"
  }),
  {
    change: "loader runtime: a module that holds what is on screen (live/), its open view and command kept",
    run: liveModuleTakenOver
  },
  {
    change: "loader runtime: modules taken over under the running entrypoints (host/, relay/, swap/)",
    run: takenOver
  },
  {
    change: "loader runtime: its bootstrap waits for a reload",
    run: context =>
      whileAppended({
        file: "src/runtime/loader.ts",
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
