// The theme-only extension, which has no code: its color, file icon and product icon themes, while they are in use
import { svg } from "#matrix/fixtures/page.ts";
import { colorTheme } from "#matrix/fixtures/theme.ts";
import { until } from "#matrix/lib/wait.ts";

import type { Case, Context } from "./context.ts";
import { changedFrom, styles, variable } from "./reads.ts";

const BACKGROUND = variable("--vscode-editor-background");
const ACTIVITY_BAR = variable("--vscode-activityBar-background");
const PRODUCT = styles("/codicon-add::?before[^}]*/g");
const ICON_URLS = styles("/url\\([^)]*file\\.svg[^)]*\\)/g");

const SELECTED = `const found = vscode.workspace.getConfiguration("workbench");
  return [found.get("colorTheme"), found.get("iconTheme"), found.get("productIconTheme")]`;

function contributed(key: string) {
  return `return vscode.extensions.all.flatMap(found => found.packageJSON.contributes?.${key} ?? []).map(theme => theme.label)`;
}

/** Chooses the three themes, as the user whose theme is developed has. */
async function selectThemes(context: Context) {
  await context.host({
    code: `const settings = vscode.workspace.getConfiguration("workbench");
      await settings.update("colorTheme", "Hot Theme", true);
      await settings.update("iconTheme", "hot-icons", true);
      await settings.update("productIconTheme", "hot-product", true);
      return "chosen"`,
    expected: "chosen"
  });
  await context.workbench({
    code: BACKGROUND,
    expected: "#"
  });
}

/** The themes the user chose stay chosen. */
function stillSelected(context: Context) {
  return context.host({
    code: SELECTED,
    expected: `"Hot Theme","hot-icons","hot-product"`
  });
}

/**
 * VS Code starts watching a theme's file only some time after applying it, and a write before then is never seen, with
 * nothing that tells when. So a first color is written until it shows; from then on one write is enough.
 */
async function watchedTheme(context: Context) {
  let writes = 0;
  await until({
    async read() {
      writes += 1;
      // Other bytes each time, so every write is a change
      await context.theme.write({
        name: "themes/color.json",
        text: `${colorTheme("#120000")}${"\n".repeat(writes % 2)}`
      });
      return context.tools.workbench(BACKGROUND);
    },
    isMet: seen => String(seen).includes("#120000")
  });
}

export const themeCases: Case[] = [
  {
    change: "color theme file",
    async run(context) {
      await selectThemes(context);
      await context.workbench({
        code: BACKGROUND,
        expected: "#1"
      });
      await watchedTheme(context);
      await context.theme.write({
        name: "themes/color.json",
        text: colorTheme("#001100")
      });
      await context.workbench({
        code: BACKGROUND,
        expected: "#001100"
      });
      await stillSelected(context);
    }
  },
  {
    change: "color theme's included file",
    async run(context) {
      await selectThemes(context);
      await context.theme.edit({
        name: "themes/base.json",
        from: "#102030",
        to: "#203040"
      });
      await context.workbench({
        code: ACTIVITY_BAR,
        expected: "#203040"
      });
    }
  },
  {
    change: "file icon theme's icon file",
    async run(context) {
      await selectThemes(context);
      await context.workbench({
        code: ICON_URLS,
        expected: "file.svg"
      });
      const before = await context.tools.workbench(ICON_URLS);
      await context.theme.write({
        name: "themes/file.svg",
        text: svg("green")
      });
      await context.workbench({
        code: changedFrom({
          code: ICON_URLS,
          before
        }),
        expected: "changed"
      });
      await stillSelected(context);
    }
  },
  {
    change: "file icon theme file",
    async run(context) {
      await selectThemes(context);
      await context.theme.write({
        name: "themes/folder.svg",
        text: svg("blue")
      });
      await context.theme.edit({
        name: "themes/icons.json",
        from: `"iconDefinitions":{`,
        to: `"folder":"folder","iconDefinitions":{"folder":{"iconPath":"./folder.svg"},`
      });
      await context.workbench({
        code: styles("/folder\\.svg/g"),
        expected: "folder.svg"
      });
      await stillSelected(context);
    }
  },
  {
    change: "product icon theme file",
    async run(context) {
      await selectThemes(context);
      await context.workbench({
        code: PRODUCT,
        expected: "A1"
      });
      await context.theme.edit({
        name: "themes/product.json",
        from: `"A1"`,
        to: `"B2"`
      });
      await context.workbench({
        code: PRODUCT,
        expected: "B2"
      });
      await stillSelected(context);
    }
  },
  {
    change: "new theme entry in package.json",
    async run(context) {
      await selectThemes(context);
      await context.theme.push({
        path: ["contributes", "themes"],
        value: {
          label: "Hot Second",
          uiTheme: "vs",
          path: "./themes/color.json"
        }
      });
      await context.host({
        code: contributed("themes"),
        expected: "Hot Second"
      });
      await context.workbench({
        code: BACKGROUND,
        expected: "#"
      });
      await stillSelected(context);
    }
  },
  {
    change: "the selected themes' own entries in package.json",
    async run(context) {
      await selectThemes(context);
      const background = await context.tools.workbench(BACKGROUND);
      await context.theme.set({
        path: ["contributes", "themes", 0, "description"],
        value: "changed"
      });
      await context.theme.set({
        path: ["contributes", "iconThemes", 0, "label"],
        value: "Hot Icons 2"
      });
      await context.theme.set({
        path: ["contributes", "productIconThemes", 0, "label"],
        value: "Hot Product 2"
      });
      await context.host({
        code: contributed("iconThemes"),
        expected: "Hot Icons 2"
      });
      await context.workbench({
        code: BACKGROUND,
        expected: String(background)
      });
      await context.workbench({
        code: PRODUCT,
        expected: "content"
      });
      await context.workbench({
        code: ICON_URLS,
        expected: "file.svg"
      });
      await stillSelected(context);
    }
  }
];
