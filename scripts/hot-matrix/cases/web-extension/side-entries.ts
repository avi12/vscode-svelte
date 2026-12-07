// Workers and TypeScript server plugins
import { rm } from "node:fs/promises";
import path from "node:path";

import { status } from "./context.ts";
import type { WebCase } from "./context.ts";

export const sideEntryCases: WebCase[] = [
  {
    change: "web: a worker is run, and swapped when edited",
    async run({ extension, tools }) {
      function worker(version: string) {
        return extension.write({
          name: "entrypoints/echo.worker.ts",
          text: `postMessage("worker-${version}");\n`
        });
      }
      await worker("v1");
      await extension.write({
        name: "entrypoints/spawner.ts",
        text: `import * as vscode from "vscode";

export default {
  kind: "extension",
  activate(context: vscode.ExtensionContext) {
    const item = vscode.window.createStatusBarItem();
    const worker = new Worker(vscode.Uri.joinPath(context.extensionUri, "out/workers/echo.cjs.js").toString(true));
    worker.onmessage = ({ data }) => {
      item.text = String(data);
      item.show();
    };
    worker.onerror = event => {
      item.text = "worker-error " + String(event.message);
      item.show();
    };
    context.subscriptions.push(item, { dispose: () => worker.terminate() });
  }
};
`
      });
      await status({
        tools,
        expected: "worker-v1"
      });
      await worker("v2");
      await status({
        tools,
        expected: "worker-v2"
      });
      await rm(path.join(extension.root, "entrypoints", "spawner.ts"));
      await rm(path.join(extension.root, "entrypoints", "echo.worker.ts"));
      await status({
        tools,
        expected: "worker-v2",
        isShown: false
      });
    }
  },
  {
    change: "web: a TypeScript server plugin is added and loaded, and an edit swaps it",
    async run({ extension, tools }) {
      function plugin(version: string) {
        return extension.write({
          name: "entrypoints/hints.tsplugin.ts",
          text: `import { defineTypeScriptPlugin } from "vscode-svelte/typescript-plugin";

export default defineTypeScriptPlugin({
  create({ info, typescript }) {
    return {
      getCompletionsAtPosition(...parameters) {
        const prior = info.languageService.getCompletionsAtPosition(...parameters);
        const added = { name: "webhint-${version}", kind: typescript.ScriptElementKind.string, sortText: "0" };
        return {
          isGlobalCompletion: false,
          isMemberCompletion: false,
          isNewIdentifierLocation: false,
          ...prior,
          entries: [added, ...(prior?.entries ?? [])]
        };
      }
    };
  }
});
`
        });
      }
      await plugin("v1");
      await extension.write({
        name: "entrypoints/completions.ts",
        text: `import * as vscode from "vscode";

export default {
  kind: "extension",
  activate(context: vscode.ExtensionContext) {
    const item = vscode.window.createStatusBarItem();
    item.show();
    const timer = setInterval(async () => {
      const [folder] = vscode.workspace.workspaceFolders ?? [];
      if (!folder) {
        return;
      }
      const uri = vscode.Uri.joinPath(folder.uri, "hinted.ts");
      await vscode.workspace.fs.writeFile(uri, new Uint8Array());
      await vscode.workspace.openTextDocument(uri);
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        "vscode.executeCompletionItemProvider",
        uri,
        new vscode.Position(0, 0)
      );
      const names = list.items.map(({ label }) => String(typeof label === "string" ? label : label.label));
      item.text = names.filter(name => name.startsWith("webhint-")).join(" ");
    }, 2000);
    context.subscriptions.push(item, { dispose: () => clearInterval(timer) });
  }
};
`
      });
      await status({
        tools,
        expected: "webhint-v1"
      });
      await plugin("v2");
      await status({
        tools,
        expected: "webhint-v2"
      });
      await rm(path.join(extension.root, "entrypoints", "completions.ts"));
      await rm(path.join(extension.root, "entrypoints", "hints.tsplugin.ts"));
    }
  }
];
