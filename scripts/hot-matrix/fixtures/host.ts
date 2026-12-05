// The fixture's host modules. Each answers with a version the cases bump, and traces how often it started
import { COMMAND, FIXTURE } from "./ids.ts";

const DEFINE = 'from "vscode-svelte/entrypoint";';

/** One file per entry, by its path in the extension folder. */
export const hostFiles: Record<string, string> = {
  "utils/trace.ts": `export interface HotState {
  runs: Record<string, number>;
  [key: string]: unknown;
}

/** What the probe reads: how often each entrypoint started, and what the running code left. */
export function trace(name: string): HotState {
  const holder = globalThis as typeof globalThis & { hotFixture?: HotState };
  const state = (holder.hotFixture ??= { runs: {} });
  state.runs[name] = (state.runs[name] ?? 0) + 1;
  return state;
}

/** Says which version of the code under \`name\` ran last, for the probe to read. */
export function mark(name: string, version: string) {
  const holder = globalThis as typeof globalThis & { hotMarks?: Record<string, string> };
  (holder.hotMarks ??= {})[name] = version;
}
`,
  "utils/shared.ts": `export const SHARED = "shared-v1";\n`,
  "utils/a/name.ts": `export const ALIASED = "alias-a";\n`,
  "utils/b/name.ts": `export const ALIASED = "alias-b";\n`,
  "_locales/en/messages.json": `{ "greeting": { "message": "message-v1" } }\n`,
  ".env": "HOT_VALUE=env-v1\n",
  "entrypoints/hello.ts": `import { commands, workspace } from "vscode";
import { defineCommand } ${DEFINE}
import { defineI18n } from "vscode-svelte/i18n";

import { ALIASED } from "#alias/name.ts";
import messages from "@/_locales/en/messages.json" with { type: "json" };
import { SHARED } from "@/utils/shared.ts";
import { trace } from "@/utils/trace.ts";

const { getMessage } = defineI18n({
  catalogs: { en: messages },
  defaultLocale: "en"
});
trace("hello");

export default defineCommand({
  command: "${COMMAND.HELLO}",
  callback: () => ["hello-v1", SHARED, ALIASED, getMessage("greeting"), workspace.getConfiguration("hot").get("greeting")]
});
void commands;
`,
  "entrypoints/bystander.ts": `import { window, workspace } from "vscode";
import { defineExtension } ${DEFINE}

import { trace } from "@/utils/trace.ts";

export default defineExtension({
  activate({ subscriptions }) {
    trace("bystander");
    subscriptions.push(window.createOutputChannel("Bystander"), workspace.onDidOpenTextDocument(() => {}));
  }
});
`,
  "entrypoints/hover.ts": `import { Hover } from "vscode";
import { defineHoverProvider } ${DEFINE}

import { trace } from "@/utils/trace.ts";

trace("hover");

export default defineHoverProvider({
  selector: { language: "${FIXTURE.LANGUAGE}" },
  createProvider: () => ({ provideHover: () => new Hover("hover-v1") })
});
`,
  "entrypoints/status.ts": `import { defineStatusBarItem } ${DEFINE}

export default defineStatusBarItem({
  id: "hot.status",
  name: "Hot status",
  text: "status-v1"
});
`,
  "entrypoints/terminal.ts": `import { defineTerminal } ${DEFINE}

export default defineTerminal({
  command: "${COMMAND.TERMINAL}",
  createOptions: () => ({ name: "terminal-v1" })
});
`,
  "entrypoints/diagnostics.ts": `import { Diagnostic, Range, Uri } from "vscode";
import { defineDiagnosticCollection } ${DEFINE}

export default defineDiagnosticCollection({
  name: "hot",
  onCollection(collection) {
    collection.set(Uri.parse("untitled:hot-diagnostics"), [new Diagnostic(new Range(0, 0, 0, 1), "diagnostic-v1")]);
  }
});
`,
  "entrypoints/controller.ts": `import { defineTestController } ${DEFINE}

import { trace } from "@/utils/trace.ts";

export default defineTestController({
  id: "hot.tests",
  label: "Hot tests",
  onController(controller) {
    controller.items.replace([controller.createTestItem("one", "test-v1")]);
    trace("controller")["testLabel"] = controller.items.get("one")?.label;
  }
});
`,
  "entrypoints/tree.ts": `import { TreeItem } from "vscode";
import { defineTreeDataProvider } ${DEFINE}

export default defineTreeDataProvider({
  viewId: "${FIXTURE.TREE_VIEW}",
  createProvider: () => ({ getChildren: () => ["tree-v1"], getTreeItem: (label: string) => new TreeItem(label) })
});
`,
  "entrypoints/panel.ts": `import { ViewColumn, window } from "vscode";
import { defineCommand } ${DEFINE}

export default defineCommand({
  command: "${COMMAND.PANEL}",
  callback() {
    const panel = window.createWebviewPanel("${FIXTURE.PANEL_VIEW}", "Panel", ViewColumn.Two, { enableScripts: true });
    panel.webview.html = "<body>panel-v1</body>";
  }
});
`,
  "entrypoints/request.ts": `import { env } from "vscode";
import { defineCommand, defineRequest } ${DEFINE}

import { trace } from "@/utils/trace.ts";

export const requests = defineRequest({
  id: "hot.request",
  async onResponse({ response }) {
    trace("response")["response"] = ["response-v1", await response.text()];
  }
});
void env;
void defineCommand;

export default requests;
`,
  "entrypoints/send.ts": `import { defineCommand } ${DEFINE}

import { requests } from "./request.ts";

export default defineCommand({
  command: "${COMMAND.REQUEST}",
  callback: (input: unknown) => requests.send({ input: String(input) })
});
`,
  "entrypoints/editor.ts": `import { defineCustomTextEditorProvider } ${DEFINE}

export default defineCustomTextEditorProvider({
  viewType: "${FIXTURE.EDITOR_VIEW}",
  createProvider: () => ({
    resolveCustomTextEditor(_document, panel) {
      panel.webview.options = { enableScripts: true };
      panel.webview.html = "<body>editor-v1</body>";
    }
  })
});
`,
  "entrypoints/notebook.ts": `import { NotebookCellData, NotebookCellKind, NotebookCellOutput, NotebookCellOutputItem, NotebookData } from "vscode";
import { defineNotebookSerializer } ${DEFINE}

export default defineNotebookSerializer({
  notebookType: "${FIXTURE.NOTEBOOK}",
  createSerializer: () => ({
    deserializeNotebook() {
      const cell = new NotebookCellData(NotebookCellKind.Code, "cell", "plaintext");
      cell.outputs = [new NotebookCellOutput([NotebookCellOutputItem.text("data", "application/x-hot")])];
      return new NotebookData([cell]);
    },
    serializeNotebook: () => new Uint8Array()
  })
});
`,
  "entrypoints/hot.renderer.ts": `export function activate() {
  return {
    renderOutputItem(_item: unknown, element: HTMLElement) {
      element.textContent = "renderer-v1";
    }
  };
}
`,
  "entrypoints/hot.preview.ts": `document.body.dataset["hot"] = "preview-v1";

export function dispose() {
  delete document.body.dataset["hot"];
}
`,
  "entrypoints/echo.server.ts": `process.stdout.write("server-v1");\n`,
  "entrypoints/echo.worker.ts": `import { parentPort } from "node:worker_threads";\n\nparentPort?.postMessage("worker-v1");\n`,
  "entrypoints/side.ts": `import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { Worker } from "node:worker_threads";

import { commands } from "vscode";
import { defineExtension } ${DEFINE}

export default defineExtension({
  activate({ subscriptions, asAbsolutePath }) {
    subscriptions.push(
      commands.registerCommand("${COMMAND.SERVER}", () =>
        spawnSync(process.execPath, [asAbsolutePath("out/servers/echo.cjs")], {
          encoding: "utf8",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }
        }).stdout
      ),
      commands.registerCommand("${COMMAND.WORKER}", async () => {
        const [message] = await once(new Worker(asAbsolutePath("out/workers/echo.cjs")), "message");
        return message;
      })
    );
  }
});
`
};
