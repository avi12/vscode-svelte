// What entrypoints declare of the manifest, while developing: written into `package.json`, swapped into the running
// window, and gone with its declaration
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Case, Context } from "#matrix/cases/context.ts";
import { SIDEBAR, textOf } from "#matrix/cases/reads.ts";
import { FIXTURE } from "#matrix/fixtures/ids.ts";
import { until } from "#matrix/lib/wait.ts";

const COMMAND_FILE = "entrypoints/declared.ts";
const SETTINGS_FILE = "entrypoints/declaredsettings.ts";
const COMMAND_ID = "hot.declared";
const SECTION = "hotDeclared";
const VIEW_FILE = "entrypoints/declaredview.ts";
const MENU_FILE = "entrypoints/declaredmenu.ts";
const VIEW_ID = "hot.declaredView";
const MENU_TITLE = "DeclaredMenu-title";
/** What the first case writes into `package.json`. */
const COMMAND_WORDS = ["Declared-v1", "Declared-v2", "ctrl+alt+j", "ctrl+alt+k", "setting-v1", "setting-v2"];
/** What the second case writes. */
const VIEW_WORDS = ["DeclaredView-v1", "DeclaredView-v2", MENU_TITLE, `view == ${VIEW_ID}`];

const COMMAND_SOURCE = `import { defineCommand } from "vscode-svelte/entrypoint";

export default defineCommand({
  command: "${COMMAND_ID}",
  title: "Declared-v1",
  keybinding: "ctrl+alt+j",
  callback: () => {}
});
`;
const SETTINGS_SOURCE = `import { defineSettings } from "vscode-svelte/entrypoint";
import * as z from "zod";

export default defineSettings({
  section: "${SECTION}",
  shape: { name: z.string().default("setting-v1") }
});
`;

const VIEW_SOURCE = `import { TreeItem } from "vscode";
import { defineTreeDataProvider } from "vscode-svelte/entrypoint";

export default defineTreeDataProvider({
  viewId: "${VIEW_ID}",
  view: { name: "DeclaredView-v1", container: "${FIXTURE.CONTAINER}" },
  createProvider: () => ({ getChildren: () => ["declared-row"], getTreeItem: (label: string) => new TreeItem(label) })
});
`;
const MENU_SOURCE = `import { defineCommand } from "vscode-svelte/entrypoint";

export default defineCommand({
  command: "hot.declaredMenu",
  title: "${MENU_TITLE}",
  icon: "$(zap)",
  callback: () => {}
});
`;
/** The labels of the sidebar's title-bar actions. */
const SIDEBAR_ACTIONS = `[...document.querySelectorAll(".part.sidebar .action-label")].map(found => found.ariaLabel).join("|")`;

/** Which of the declared contributions VS Code holds, and the setting's default as the configuration answers it. */
const HELD = `const held = vscode.extensions.all.filter(found => found.id.startsWith("${FIXTURE.ID}"))
  .map(found => found.packageJSON.contributes ?? {});
  const commands = held.flatMap(found => found.commands ?? []).filter(found => found.command === "${COMMAND_ID}");
  const keys = held.flatMap(found => found.keybindings ?? []).filter(found => found.command === "${COMMAND_ID}");
  const titles = [...new Set(commands.map(found => found.title))];
  const shortcuts = [...new Set(keys.map(found => found.key))];
  const value = vscode.workspace.getConfiguration("${SECTION}").get("name");
  return \`titles \${titles}; keys \${shortcuts}; setting \${value}\``;

/** Waits until of `words`, `package.json` holds just `expected`. */
async function written({
  context,
  words = COMMAND_WORDS,
  expected
}: {
  context: Context;
  words?: string[];
  expected: string[];
}) {
  await until({
    async read() {
      const text = await readFile(path.join(context.fixture.root, "package.json"), "utf8");
      return words.filter(found => text.includes(found));
    },
    isMet: seen => seen.join() === expected.join()
  });
}

/** The command palette's row, which shows the title and the shortcut the window resolves. */
async function listed({ context, title, shortcut }: { context: Context; title: string; shortcut: string }) {
  await context.ask(`await vscode.commands.executeCommand("workbench.action.quickOpen", ">${title}")`);
  const rows = textOf(".quick-input-list .monaco-list-row");
  await until({
    read: () => context.tools.workbench(rows),
    isMet: seen => String(seen).includes(title) && String(seen).includes(shortcut)
  });
  await context.ask(`await vscode.commands.executeCommand("workbench.action.closeQuickOpen")`);
}

export const declarationCases: Case[] = [
  {
    change: "entrypoint declarations: title, keybinding and settings",
    async run(context) {
      await context.fixture.write({
        name: COMMAND_FILE,
        text: COMMAND_SOURCE
      });
      await context.fixture.write({
        name: SETTINGS_FILE,
        text: SETTINGS_SOURCE
      });
      await written({
        context,
        expected: ["Declared-v1", "ctrl+alt+j", "setting-v1"]
      });
      await context.host({
        code: HELD,
        expected: "titles Declared-v1; keys ctrl+alt+j; setting setting-v1"
      });
      await listed({
        context,
        title: "Declared-v1",
        shortcut: "J"
      });
      await context.fixture.edit({
        name: COMMAND_FILE,
        from: `title: "Declared-v1",\n  keybinding: "ctrl+alt+j"`,
        to: `title: "Declared-v2",\n  keybinding: "ctrl+alt+k"`
      });
      await context.fixture.edit({
        name: SETTINGS_FILE,
        from: "setting-v1",
        to: "setting-v2"
      });
      await written({
        context,
        expected: ["Declared-v2", "ctrl+alt+k", "setting-v2"]
      });
      await context.host({
        code: HELD,
        expected: "titles Declared-v2; keys ctrl+alt+k; setting setting-v2"
      });
      await listed({
        context,
        title: "Declared-v2",
        shortcut: "K"
      });
      await context.fixture.remove(COMMAND_FILE);
      await context.fixture.remove(SETTINGS_FILE);
      await written({
        context,
        expected: []
      });
      await context.host({
        code: HELD,
        expected: "titles ; keys ; setting undefined"
      });
    }
  },
  {
    change: "entrypoint declarations: view and menu",
    async run(context) {
      await context.fixture.write({
        name: VIEW_FILE,
        text: VIEW_SOURCE
      });
      await context.fixture.write({
        name: MENU_FILE,
        text: MENU_SOURCE
      });
      await written({
        context,
        words: VIEW_WORDS,
        expected: ["DeclaredView-v1", MENU_TITLE]
      });
      await context.host({
        code: `await vscode.commands.executeCommand("${VIEW_ID}.focus"); return "focused"`,
        expected: "focused"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "DeclaredView-v1"
      });
      await context.fixture.edit({
        name: VIEW_FILE,
        from: "DeclaredView-v1",
        to: "DeclaredView-v2"
      });
      await context.fixture.edit({
        name: MENU_FILE,
        from: `icon: "$(zap)",`,
        to: `icon: "$(zap)",\n  menus: { "view/title": { when: "view == ${VIEW_ID}", group: "navigation" } },`
      });
      await written({
        context,
        words: VIEW_WORDS,
        expected: ["DeclaredView-v2", MENU_TITLE, `view == ${VIEW_ID}`]
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "DeclaredView-v2"
      });
      await context.workbench({
        code: SIDEBAR_ACTIONS,
        expected: MENU_TITLE
      });
      await context.fixture.remove(VIEW_FILE);
      await context.fixture.remove(MENU_FILE);
      await written({
        context,
        words: VIEW_WORDS,
        expected: []
      });
    }
  }
];
