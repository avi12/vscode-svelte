// A TypeScript server plugin written while developing: contributed to the running window, loaded by tsserver, and
// swapped by an edit in the tsserver that loaded it
import path from "node:path";

import type { Case, Context } from "#matrix/cases/context.ts";
import { until } from "#matrix/lib/wait.ts";

const PLUGIN_FILE = "entrypoints/hothints.tsplugin.ts";
const TARGET_FILE = "plugin-target.ts";
const FIRST = "hothint-v1";
const SECOND = "hothint-v2";
/** What the completion of the tsserver's process id begins with. */
const SERVER_MARK = "hotserver-";
/** Starting tsserver with a new plugin takes longer than a swap. */
const PATIENCE = 90_000;

const SOURCE = `import { defineTypeScriptPlugin } from "vscode-svelte/typescript-plugin";

export default defineTypeScriptPlugin({
  create({ info, typescript }) {
    // The syntax server answers too while the other one loads the project; only that one's process is compared
    if (info.project.projectService.serverMode !== typescript.LanguageServiceMode.Semantic) {
      return {};
    }

    return {
    getCompletionsAtPosition(...parameters) {
      const prior = info.languageService.getCompletionsAtPosition(...parameters);
      const added = ["${FIRST}", \`${SERVER_MARK}\${process.pid}\`].map(name => ({
        name,
        kind: typescript.ScriptElementKind.string,
        sortText: "0"
      }));
      return {
        isGlobalCompletion: false,
        isMemberCompletion: false,
        isNewIdentifierLocation: false,
        ...prior,
        entries: [...added, ...(prior?.entries ?? [])]
      };
    }
    };
  }
});
`;

/** The plugin's completions in a TypeScript file of the workspace. */
function completions({ fixture, ask }: Context) {
  const file = JSON.stringify(path.join(fixture.root, TARGET_FILE));
  return ask(
    `const uri = vscode.Uri.file(${file});
    await vscode.workspace.openTextDocument(uri);
    const list = await vscode.commands.executeCommand("vscode.executeCompletionItemProvider", uri,
      new vscode.Position(0, 0));
    return list.items.map(item => item.label.label ?? item.label)
      .filter(label => label.startsWith("hothint-") || label.startsWith("${SERVER_MARK}")).join(" ")`
  );
}

/** Waits for the plugin to complete `expected`; answers every completion of it. */
async function completes({ context, expected }: { context: Context; expected: string }) {
  const seen = await until({
    read: () => completions(context),
    isMet: found => String(found).includes(expected),
    patience: PATIENCE
  });
  return String(seen);
}

function serverOf(completion: string) {
  return completion.split(" ").find(label => label.startsWith(SERVER_MARK));
}

export const typeScriptPluginCases: Case[] = [
  {
    change: "a TypeScript server plugin is added, and an edit swaps it in the same tsserver",
    async run(context) {
      const { fixture } = context;
      await fixture.write({
        name: TARGET_FILE,
        text: "\n"
      });
      await fixture.write({
        name: PLUGIN_FILE,
        text: SOURCE
      });
      const before = await completes({
        context,
        expected: FIRST
      });
      await fixture.edit({
        name: PLUGIN_FILE,
        from: FIRST,
        to: SECOND
      });
      const after = await completes({
        context,
        expected: SECOND
      });
      // Twice would be the plugin loaded twice
      const isDoubled = after.split(" ").filter(label => label === SECOND).length > 1;
      if (isDoubled) {
        throw new Error(`the plugin decorates twice: ${after}`);
      }

      if (serverOf(before) !== serverOf(after)) {
        throw new Error(`tsserver restarted: ${before} became ${after}`);
      }
    }
  }
];
