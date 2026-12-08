// What belongs to which entrypoint
import { rm } from "node:fs/promises";
import path from "node:path";

import { pendingPage } from "#matrix/cases/pending.ts";
import { element } from "#matrix/cases/reads.ts";
import { until } from "#matrix/lib/wait.ts";

import { status } from "./context.ts";
import type { WebCase } from "./context.ts";

export const scopeCases: WebCase[] = [
  {
    change:
      "web: what registers after an await in a shared module is its entrypoint's, and its open panel keeps its page",
    async run({ extension, tools, log }) {
      await extension.write({
        name: "utils/later.ts",
        text: `import * as vscode from "vscode";

export async function later(context: vscode.ExtensionContext, name: string, version: string) {
  for await (const wait of [new Promise(resolve => setTimeout(resolve, 20))]) {
    void wait;
  }
  const item = vscode.window.createStatusBarItem();
  item.text = name + "-" + version;
  item.command = "webFixture." + name;
  item.show();
  context.subscriptions.push(
    item,
    vscode.commands.registerCommand("webFixture." + name, async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
      const panel = vscode.window.createWebviewPanel("webLater", "Later", vscode.ViewColumn.Two);
      panel.webview.html = "<p id='later'>" + name + "-panel-" + version + "</p>";
      context.subscriptions.push(panel);
    })
  );
}
`
      });
      function entrypoint(name: string) {
        return extension.write({
          name: `entrypoints/${name}.ts`,
          text: `import * as vscode from "vscode";
import { later } from "../utils/later.ts";

export default {
  kind: "extension",
  activate(context: vscode.ExtensionContext) {
    return later(context, "${name}", "v1");
  }
};
`
        });
      }
      await entrypoint("first");
      await entrypoint("second");
      await status({
        tools,
        expected: "second-v1"
      });
      await status({
        tools,
        expected: "first-v1"
      });
      function open(version: string) {
        return tools.workbench(
          `[...document.querySelectorAll(".statusbar-item a")].find(item => item.textContent === "first-${version}").click()`
        );
      }
      await open("v1");
      function panel(expected: string) {
        return until({
          read: () => tools.webviews(element("later")),
          isMet: seen => JSON.stringify(seen).includes(expected)
        });
      }
      await panel("first-panel-v1");
      const pending = await pendingPage({
        log,
        viewType: "webLater"
      });
      await extension.edit({
        name: "entrypoints/first.ts",
        from: `"v1"`,
        to: `"v2"`
      });
      await status({
        tools,
        expected: "first-v2"
      });
      await status({
        tools,
        expected: "first-v1",
        isShown: false
      });
      await pending();
      await panel("first-panel-v1");
      // A middle click closes a tab
      await tools.workbench(
        `document.querySelector('.tab[aria-label^="Later"]').dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true }))`
      );
      await until({
        read: () => tools.workbench(`document.querySelectorAll('.tab[aria-label^="Later"]').length`),
        isMet: seen => seen === 0
      });
      await open("v2");
      await panel("first-panel-v2");
      const said = await log();
      if (said.includes("webFixture.first' already exists")) {
        throw new Error("the command was registered twice");
      }

      for (const name of ["first", "second"]) {
        await rm(path.join(extension.root, "entrypoints", `${name}.ts`));
      }
      await status({
        tools,
        expected: "second-v1",
        isShown: false
      });
    }
  }
];
