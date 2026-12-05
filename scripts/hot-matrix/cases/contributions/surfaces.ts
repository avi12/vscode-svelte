// Contributions shown in the window: commands, menus, views and editors
import type { Case } from "#matrix/cases/context.ts";
import { element, SIDEBAR } from "#matrix/cases/reads.ts";
import { COMMAND, FIXTURE } from "#matrix/fixtures/ids.ts";

import { contributed, declared, palette, showPageView } from "./shared.ts";

const surfaces: Case[] = [
  {
    change: "contributes.commands (title)",
    async run(context) {
      await context.fixture.set({
        path: ["contributes", "commands", 0, "title"],
        value: "Renamed-v2"
      });
      await context.host({
        code: contributed("commands"),
        expected: "Renamed-v2"
      });
      await palette({
        context,
        title: "Renamed-v2"
      });
    }
  },
  {
    change: "contributes.commands (new)",
    async run(context) {
      await context.fixture.push({
        path: ["contributes", "commands"],
        value: {
          command: "hot.new",
          title: "Brand-new-v2"
        }
      });
      await context.host({
        code: contributed("commands"),
        expected: "Brand-new-v2"
      });
      await palette({
        context,
        title: "Brand-new-v2"
      });
    }
  },
  {
    change: "contributes.menus",
    async run(context) {
      await showPageView(context);
      await context.fixture.push({
        path: ["contributes", "menus", "view/title"],
        value: {
          command: COMMAND.PANEL,
          when: `view == ${FIXTURE.PAGE_VIEW}`,
          group: "navigation"
        }
      });
      const labels = `[...document.querySelectorAll(".part.sidebar .action-label")].map(found => found.ariaLabel).join("|")`;
      await context.workbench({
        code: labels,
        expected: COMMAND.PANEL
      });
    }
  },
  declared({
    change: "contributes.keybindings",
    key: "keybindings",
    path: ["contributes", "keybindings", 0, "args"],
    value: "key-v2"
  }),
  {
    change: "contributes.configuration",
    async run(context) {
      await context.fixture.set({
        path: ["contributes", "configuration", "properties", "hot.greeting", "default"],
        value: "default-v2"
      });
      await context.host({
        code: `return vscode.workspace.getConfiguration("hot").get("greeting")`,
        expected: "default-v2"
      });
    }
  },
  {
    change: "contributes.viewsContainers (title)",
    async run(context) {
      await showPageView(context);
      await context.fixture.set({
        path: ["contributes", "viewsContainers", "activitybar", 0, "title"],
        value: "Box v2"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "Box v2"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "tree-v"
      });
      await context.webview({
        code: element("component"),
        expected: "component"
      });
    }
  },
  {
    change: "contributes.views (name)",
    async run(context) {
      await showPageView(context);
      await context.fixture.set({
        path: ["contributes", "views", FIXTURE.CONTAINER, 1, "name"],
        value: "Tree v2"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "Tree v2"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "tree-v"
      });
    }
  },
  {
    change: "contributes.views (new view and its code)",
    async run(context) {
      await context.fixture.write({
        name: "entrypoints/second.ts",
        text: `import { TreeItem } from "vscode";
import { defineTreeDataProvider } from "vscode-svelte/entrypoint";

export default defineTreeDataProvider({
  viewId: "hot.second",
  createProvider: () => ({ getChildren: () => ["second-v1"], getTreeItem: (label: string) => new TreeItem(label) })
});
`
      });
      await context.fixture.push({
        path: ["contributes", "views", FIXTURE.CONTAINER],
        value: {
          id: "hot.second",
          name: "Second"
        }
      });
      await context.host({
        code: `await vscode.commands.executeCommand("hot.second.focus"); return "focused"`,
        expected: "focused"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "second-v1"
      });
    }
  },
  declared({
    change: "contributes.viewsWelcome",
    key: "viewsWelcome",
    path: ["contributes", "viewsWelcome", 0, "contents"],
    value: "welcome-v2"
  }),
  declared({
    change: "contributes.customEditors",
    key: "customEditors",
    path: ["contributes", "customEditors", 0, "displayName"],
    value: "Hot editor-v2"
  }),
  declared({
    change: "contributes.notebooks",
    key: "notebooks",
    path: ["contributes", "notebooks", 0, "displayName"],
    value: "Hot notebook-v2"
  }),
  declared({
    change: "contributes.notebookRenderer",
    key: "notebookRenderer",
    path: ["contributes", "notebookRenderer", 0, "displayName"],
    value: "Hot renderer-v2"
  })
];

const untouched: Case[] = [
  {
    change: "contributes.commands, with a page open",
    async run(context) {
      await showPageView(context);
      await context.webview({
        code: element("component"),
        expected: "component"
      });
      await context.tools.webviews(`page.getElementById("count") ? (page.defaultView.matrixMark = "same") : undefined`);
      await context.fixture.set({
        path: ["contributes", "commands", 1, "title"],
        value: "Other-v2"
      });
      await context.host({
        code: contributed("commands"),
        expected: "Other-v2"
      });
      await context.webview({
        code: `page.getElementById("count") ? page.defaultView.matrixMark : undefined`,
        expected: "same"
      });
    }
  }
];

export const surfaceCases = [...surfaces, ...untouched];
