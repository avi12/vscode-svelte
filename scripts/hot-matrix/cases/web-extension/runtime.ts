// The web APIs and the web runtime itself
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { until } from "#matrix/lib/wait.ts";

import { status } from "./context.ts";
import type { WebCase } from "./context.ts";

export const runtimeCases: WebCase[] = [
  {
    change: "web: vscode-svelte/web runs in the web host",
    async run({ extension, tools }) {
      await extension.write({
        name: "entrypoints/apis.ts",
        text: `import * as vscode from "vscode";
import { createWeb } from "vscode-svelte/web";

export default {
  kind: "extension",
  async activate(context: vscode.ExtensionContext) {
    const { chrome } = createWeb({ context });
    await chrome.storage.local.set({ greeting: "stored" });
    const { greeting } = await chrome.storage.local.get("greeting");
    const { os } = await chrome.runtime.getPlatformInfo();
    const item = vscode.window.createStatusBarItem();
    item.text = "web-apis " + greeting + " " + os;
    item.show();
    context.subscriptions.push(item);
  }
};
`
      });
      await status({
        tools,
        expected: "web-apis stored win"
      });
      await rm(path.join(extension.root, "entrypoints", "apis.ts"));
      await status({
        tools,
        expected: "web-apis",
        isShown: false
      });
    }
  },
  {
    change: "web: an edit of the web runtime swaps",
    async run({ log }) {
      const file = fileURLToPath(new URL("../../../../src/runtime/web/session.cjs", import.meta.url));
      const source = await readFile(file, "utf8");
      try {
        await writeFile(
          file,
          `${source}// matrix
`
        );
        await until({
          read: log,
          isMet: said => said.includes("Took over the changed web runtime")
        });
      } finally {
        await writeFile(file, source);
      }
    }
  }
];
