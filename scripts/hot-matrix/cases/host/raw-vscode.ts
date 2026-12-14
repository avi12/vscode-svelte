// A host module that uses `vscode` raw: each edit is a new generation, and what it registered is gone, not doubled
import type { Case, Context } from "#matrix/cases/context.ts";

const RAW_COMMAND = "matrix.raw";
const EDITIONS = 5;
const FILE = "entrypoints/raw.ts";

function rawModule(edition: number) {
  return `import { commands, window, workspace } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

const fires = ((globalThis as { __rawFires?: string[] }).__rawFires ??= []);

export default defineBackground({
  activate() {
    // Not through any wrapper of the framework: the module's own calls
    workspace.onDidOpenTextDocument(() => fires.push("raw-v${edition}"));
    window.onDidChangeWindowState(() => fires.push("window-v${edition}"));
    commands.registerCommand("${RAW_COMMAND}", () => "raw-v${edition}");
  }
});
`;
}

async function swapTo({ context, edition }: { context: Context; edition: number }) {
  await context.fixture.write({
    name: FILE,
    text: rawModule(edition)
  });
  await context.host({
    code: `return vscode.commands.executeCommand("${RAW_COMMAND}")`,
    expected: `raw-v${edition}`
  });
}

export const rawVscodeCases: Case[] = [
  {
    change: "raw vscode listener and command, swapped five times",
    async run(context) {
      for (let edition = 1; edition <= EDITIONS; edition += 1) {
        await swapTo({
          context,
          edition
        });
      }

      // One document opens once: only the newest generation's listener answers
      await context.host({
        code: `(globalThis.__rawFires ??= []).length = 0;
          await vscode.workspace.openTextDocument({ content: "raw" });
          await new Promise(resolve => setTimeout(resolve, 300));
          return globalThis.__rawFires.join(",")`,
        expected: `"raw-v${EDITIONS}"`
      });
    }
  },
  {
    change: "raw vscode module removed",
    async run(context) {
      await context.fixture.remove(FILE);
      await context.host({
        code: `(globalThis.__rawFires ??= []).length = 0;
          await vscode.workspace.openTextDocument({ content: "raw" });
          await new Promise(resolve => setTimeout(resolve, 300));
          return globalThis.__rawFires.length + "," + (await vscode.commands.getCommands()).includes("${RAW_COMMAND}")`,
        expected: `"0,false"`
      });
    }
  }
];
