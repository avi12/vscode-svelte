// Changes while the extension runs in a real web worker extension host, with `vscode-dev --web`
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { element } from "#matrix/cases/reads.ts";
import type { DevTools } from "#matrix/lib/cdp.ts";
import { until } from "#matrix/lib/wait.ts";

import { folder } from "./context.ts";

const STATUS_BAR = `[...document.querySelectorAll(".statusbar-item")].map(item => item.textContent).join("|")`;
const ACTIVITY_BAR = `[...document.querySelectorAll(".activitybar .action-label")].map(item => item.getAttribute("aria-label")).join("|")`;
const WORKER = /worker:(\w+)/u;
const PAGE_MARK = `page.getElementById("title") ? page.defaultView.matrixMark : undefined`;

/** What the web cases work with. */
export interface WebContext {
  extension: ReturnType<typeof folder>;
  tools: DevTools;
  /** What the loader wrote to its output channel. */
  log: () => Promise<string>;
}

export interface WebCase {
  change: string;
  run(web: WebContext): Promise<void>;
}

export function webContext({ root, tools, log }: { root: string } & Pick<WebContext, "tools" | "log">) {
  return {
    extension: folder(root),
    tools,
    log
  } satisfies WebContext;
}

function status({ tools, expected, isShown = true }: { tools: DevTools; expected: string; isShown?: boolean }) {
  return until({
    read: () => tools.workbench(STATUS_BAR),
    isMet: seen => String(seen).includes(expected) === isShown
  });
}

/** What no change may disturb: the web worker, and the window. */
export async function webSurvivors({ tools }: WebContext) {
  await tools.workbench("window.matrixMark ??= Math.random()");
  const mark = await tools.workbench("window.matrixMark");
  const shown = await status({
    tools,
    expected: "worker:"
  });
  return `worker ${WORKER.exec(String(shown))?.[1]}, window ${mark}`;
}

/** Waits until the extension shows its first version, in the status bar and the page. */
export async function webStarted({ tools }: WebContext) {
  await status({
    tools,
    expected: "entry-v1 label-v1"
  });
  await until({
    read: () => tools.webviews(element("title")),
    isMet: seen => JSON.stringify(seen).includes("page-v1")
  });
}

export const webExtensionCases: WebCase[] = [
  {
    change: "web: a module two files away from the entrypoint",
    async run({ extension, tools }) {
      await extension.edit({
        name: "utils/label.ts",
        from: "label-v1",
        to: "label-v2"
      });
      await status({
        tools,
        expected: "entry-v1 label-v2"
      });
    }
  },
  {
    change: "web: a host entrypoint, its command registered again",
    async run({ extension, tools, log }) {
      await extension.edit({
        name: "entrypoints/status.ts",
        from: "entry-v1",
        to: "entry-v2"
      });
      await status({
        tools,
        expected: "entry-v2 label-v2"
      });
      const said = await log();
      if (said.includes("already exists")) {
        throw new Error("the command was registered twice");
      }
    }
  },
  {
    change: "web: a broken edit keeps the running version, and the fix applies",
    async run({ extension, tools, log }) {
      await extension.edit({
        name: "utils/label.ts",
        from: `parse("label-v2")`,
        to: `parse(`
      });
      await until({
        read: log,
        isMet: said => said.includes("Kept the running version of status")
      });
      await status({
        tools,
        expected: "label-v2"
      });
      await extension.edit({
        name: "utils/label.ts",
        from: `parse(`,
        to: `parse("label-v3")`
      });
      await status({
        tools,
        expected: "label-v3"
      });
    }
  },
  {
    change: "web: a Node builtin is refused by name",
    async run({ extension, tools, log }) {
      const before = await extension.read("utils/label.ts");
      await extension.write({
        name: "utils/label.ts",
        text: `export { sep as label } from "node:fs";\n`
      });
      await until({
        read: log,
        isMet: said => said.includes("node:fs, which the web extension host")
      });
      await extension.write({
        name: "utils/label.ts",
        text: before.replace("label-v3", "label-v4")
      });
      await status({
        tools,
        expected: "label-v4"
      });
    }
  },
  {
    change: "web: path and events are answered",
    async run({ extension, tools }) {
      const before = await extension.read("utils/label.ts");
      await extension.write({
        name: "utils/label.ts",
        text: `import { EventEmitter } from "node:events";
import path from "node:path";

export const label: string = String(new EventEmitter().emit("x")) + path.join("-", "builtins");
`
      });
      await status({
        tools,
        expected: "false-/builtins"
      });
      await extension.write({
        name: "utils/label.ts",
        text: before
      });
      await status({
        tools,
        expected: "label-v4"
      });
    }
  },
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
      const file = fileURLToPath(new URL("../../../src/runtime/web/session.cjs", import.meta.url));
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
  },
  {
    change: "web: what registers after an await in a shared module is its entrypoint's, and its panel reopens",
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
      await tools.workbench(
        `[...document.querySelectorAll(".statusbar-item a")].find(item => item.textContent === "first-v1").click()`
      );
      function panel(expected: string) {
        return until({
          read: () => tools.webviews(element("later")),
          isMet: seen => JSON.stringify(seen).includes(expected)
        });
      }
      await panel("first-panel-v1");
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
  },
  {
    change: "web: a contributed view container and its translation, added, edited and removed",
    async run({ extension, tools, log }) {
      const manifest = await extension.read("package.json");
      function title({ expected, isShown = true }: { expected: string; isShown?: boolean }) {
        return until({
          read: () => tools.workbench(ACTIVITY_BAR),
          isMet: seen => String(seen).includes(expected) === isShown
        });
      }
      await extension.write({
        name: "package.nls.json",
        text: `{ "container": "translated-v1" }
`
      });
      await extension.write({
        name: "package.json",
        text: JSON.stringify({
          ...JSON.parse(manifest),
          contributes: {
            viewsContainers: {
              activitybar: [
                {
                  id: "webMatrix",
                  title: "%container%",
                  icon: "$(beaker)"
                }
              ]
            },
            views: {
              webMatrix: [
                {
                  id: "webMatrix.view",
                  name: "%container%"
                }
              ]
            }
          }
        })
      });
      await title({ expected: "translated-v1" });
      await extension.write({
        name: "package.nls.json",
        text: `{ "container": "translated-v2" }
`
      });
      await title({ expected: "translated-v2" });
      await extension.write({
        name: "package.json",
        text: manifest
      });
      await title({
        expected: "translated-v2",
        isShown: false
      });
      const said = await log();
      if (said.includes("not applied")) {
        throw new Error("the contributions were not applied");
      }
    }
  },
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
  },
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
