// The fixture of the web extension host: a status bar item over a shared module, and a panel with a page
import path from "node:path";

import { linkModules, writeAll } from "./write.ts";

/** What the fixture's files say, which the cases replace. */
const STATUS = `import * as vscode from "vscode";

import { label } from "../utils/label.ts";

export default {
  kind: "extension",
  activate(context: vscode.ExtensionContext) {
    const state = globalThis as { matrixWorker?: string };
    state.matrixWorker ??= Math.random().toString(36).slice(2);
    const item = vscode.window.createStatusBarItem();
    item.text = \`entry-v1 \${label} worker:\${state.matrixWorker}\`;
    item.show();
    context.subscriptions.push(item, vscode.commands.registerCommand("webFixture.hello", () => label));
  }
};
`;

const PANEL = `import * as vscode from "vscode";
import { showPage } from "vscode-svelte/webview";

export default {
  kind: "extension",
  activate(context: vscode.ExtensionContext) {
    const panel = vscode.window.createWebviewPanel("webFixture", "Web fixture", vscode.ViewColumn.One, {
      enableScripts: true
    });
    context.subscriptions.push(
      panel,
      showPage({ webview: panel.webview, extensionUri: context.extensionUri, page: "view" })
    );
  }
};
`;

const FILES: Record<string, string> = {
  "entrypoints/status.ts": STATUS,
  "entrypoints/panel.ts": PANEL,
  "entrypoints/view/main.ts": `import { mount } from "svelte";

import App from "./App.svelte";

const target = document.getElementById("app");
if (target) {
  mount(App, { target });
}
`,
  "entrypoints/view/App.svelte": `<p id="title">page-v1</p>\n`,
  // A dependency, which the bridge bundles for the worker
  "utils/label.ts": `import * as z from "zod/mini";

export const label: string = z.string().parse("label-v1");
`,
  "vite.config.ts": `import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [svelte()] });
`,
  "tsconfig.json": `{}\n`,
  "bun.lock": `{}\n`
};

const MANIFEST = {
  name: "web-fixture",
  publisher: "matrix",
  version: "0.0.1",
  type: "module",
  main: "./out/extension.cjs",
  browser: "./out/web.cjs",
  engines: {
    vscode: "^1.105.0"
  },
  activationEvents: ["onStartupFinished"]
};

/** Writes the web extension into `base`, its pages served on `port`. */
export async function writeWebExtension({ base, port }: { base: string; port: number }) {
  const root = path.join(base, "web-extension");
  await writeAll({
    root,
    files: {
      ...FILES,
      "package.json": `${JSON.stringify(MANIFEST, null, 2)}\n`,
      "vscode-svelte.config.ts": `import { defineConfig } from "vscode-svelte/config";

export default defineConfig({ dev: { server: { port: ${port} } } });
`
    }
  });
  await linkModules(root);
  return root;
}
