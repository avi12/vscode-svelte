// Entrypoints that come and go, and webview pages
import { rm } from "node:fs/promises";
import path from "node:path";

import { element } from "#matrix/cases/reads.ts";
import { until } from "#matrix/lib/wait.ts";

import { status } from "./context.ts";
import type { WebCase } from "./context.ts";

const PAGE_MARK = `page.getElementById("title") ? page.defaultView.matrixMark : undefined`;

export const surfaceCases: WebCase[] = [
  {
    change: "web: an entrypoint added and removed",
    async run({ extension, tools }) {
      await extension.write({
        name: "entrypoints/added.ts",
        text: `import * as vscode from "vscode";
export default {
  kind: "extension",
  activate(context: vscode.ExtensionContext) {
    const item = vscode.window.createStatusBarItem();
    item.text = "added-v1";
    item.show();
    context.subscriptions.push(item);
  }
};
`
      });
      await status({
        tools,
        expected: "added-v1"
      });
      await rm(path.join(extension.root, "entrypoints", "added.ts"));
      await status({
        tools,
        expected: "added-v1",
        isShown: false
      });
    }
  },
  {
    change: "web: a webview page, which is not loaded again",
    async run({ extension, tools }) {
      await tools.webviews(`page.getElementById("title") ? (page.defaultView.matrixMark = "kept") : undefined`);
      await extension.edit({
        name: "entrypoints/view/App.svelte",
        from: "page-v1",
        to: "page-v2"
      });
      await until({
        read: () => tools.webviews(element("title")),
        isMet: seen => JSON.stringify(seen).includes("page-v2")
      });
      const mark = await tools.webviews(PAGE_MARK);
      if (!JSON.stringify(mark).includes("kept")) {
        throw new Error("the page was loaded again");
      }
    }
  }
];
