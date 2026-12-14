// Entrypoints and shared modules coming, going, renamed and broken, and the bundles beside the host modules
import type { Case } from "#matrix/cases/context.ts";
import { HELLO, HOVER } from "#matrix/cases/reads.ts";
import { COMMAND } from "#matrix/fixtures/ids.ts";

import { edit, run, versioned } from "./shared.ts";

function addedModule(version: string) {
  return `import { defineCommand } from "vscode-svelte/entrypoints";

export default defineCommand({ command: "${COMMAND.ADDED}", callback: () => "${version}" });
`;
}

const files: Case[] = [
  {
    change: "added entrypoint",
    async run(context) {
      await context.fixture.write({
        name: "entrypoints/added.ts",
        text: addedModule("added-v1")
      });
      await context.host({
        code: run(COMMAND.ADDED),
        expected: "added-v1"
      });
    }
  },
  {
    change: "renamed entrypoint",
    async run(context) {
      await context.fixture.rename({
        from: "entrypoints/added.ts",
        to: "entrypoints/moved.ts"
      });
      await edit({
        context,
        name: "entrypoints/moved.ts",
        from: "added-v1",
        to: "added-v2"
      });
      await context.host({
        code: run(COMMAND.ADDED),
        expected: "added-v2"
      });
    }
  },
  {
    change: "deleted entrypoint",
    async run(context) {
      await context.fixture.remove("entrypoints/moved.ts");
      await context.host({
        code: `return (await vscode.commands.getCommands()).filter(found => found === "${COMMAND.ADDED}").length === 0
          ? "no handler" : vscode.commands.executeCommand("${COMMAND.ADDED}").then(() => "still runs", () => "no handler")`,
        expected: "no handler"
      });
    }
  },
  {
    change: "added shared module",
    async run(context) {
      await context.fixture.write({
        name: "utils/extra.ts",
        text: `export const EXTRA = "extra-v1";\n`
      });
      await edit({
        context,
        name: "utils/shared.ts",
        from: `"shared-v2";`,
        to: `"shared-v3";\nexport * from "./extra.ts";`
      });
      await context.host({
        code: HELLO,
        expected: "shared-v3"
      });
    }
  },
  {
    change: "renamed shared module",
    async run(context) {
      await context.fixture.rename({
        from: "utils/extra.ts",
        to: "utils/more.ts"
      });
      await edit({
        context,
        name: "utils/shared.ts",
        from: "./extra.ts",
        to: "./more.ts"
      });
      await edit({
        context,
        name: "utils/shared.ts",
        from: "shared-v3",
        to: "shared-v4"
      });
      await context.host({
        code: HELLO,
        expected: "shared-v4"
      });
    }
  },
  {
    change: "deleted shared module",
    async run(context) {
      await edit({
        context,
        name: "utils/shared.ts",
        from: `export * from "./more.ts";`,
        to: ""
      });
      await context.fixture.remove("utils/more.ts");
      await edit({
        context,
        name: "utils/shared.ts",
        from: "shared-v4",
        to: "shared-v5"
      });
      await context.host({
        code: HELLO,
        expected: "shared-v5"
      });
    }
  },
  {
    change: "syntax error, then the fix",
    async run(context) {
      await edit({
        context,
        name: "utils/shared.ts",
        from: `"shared-v5"`,
        to: `"shared-v5" (`
      });
      await context.host({
        code: HELLO,
        expected: "shared-v5"
      });
      await edit({
        context,
        name: "utils/shared.ts",
        from: `"shared-v5" (`,
        to: `"shared-v6"`
      });
      await context.host({
        code: HELLO,
        expected: "shared-v6"
      });
    }
  },
  {
    change: "throw in activate, then the fix",
    async run(context) {
      await edit({
        context,
        name: "entrypoints/hover.ts",
        from: `trace("hover");`,
        to: `throw new Error("broken on purpose");`
      });
      await context.host({
        code: HOVER,
        expected: "hover-v2"
      });
      await edit({
        context,
        name: "entrypoints/hover.ts",
        from: `throw new Error("broken on purpose");`,
        to: `trace("hover");`
      });
      await edit({
        context,
        name: "entrypoints/hover.ts",
        from: "hover-v2",
        to: "hover-v3"
      });
      await context.host({
        code: HOVER,
        expected: "hover-v3"
      });
    }
  }
];

const sides: Case[] = [
  versioned({
    change: "server entry",
    file: "entrypoints/echo.server.ts",
    from: "server-v1",
    code: run(COMMAND.SERVER)
  }),
  versioned({
    change: "worker entry",
    file: "entrypoints/echo.worker.ts",
    from: "worker-v1",
    code: run(COMMAND.WORKER)
  }),
  {
    change: "notebook renderer entry",
    async run(context) {
      await context.fixture.write({
        name: "sample.hotnb",
        text: ""
      });
      await context.ask(
        `const notebook = await vscode.workspace.openNotebookDocument(
          vscode.Uri.file(${JSON.stringify(`${context.fixture.root}/sample.hotnb`)}));
        await vscode.window.showNotebookDocument(notebook)`
      );
      await context.webview({
        code: "page.body.textContent",
        expected: "renderer-v1"
      });
      await edit({
        context,
        name: "entrypoints/hot.renderer.ts",
        from: "renderer-v1",
        to: "renderer-v2"
      });
      await context.webview({
        code: "page.body.textContent",
        expected: "renderer-v2"
      });
    }
  }
];

const previews: Case[] = [
  {
    change: "markdown preview script entry",
    async run(context) {
      await context.fixture.write({
        name: "sample.md",
        text: "# sample\n"
      });
      await context.ask(
        `await vscode.commands.executeCommand("markdown.showPreview",
        vscode.Uri.file(${JSON.stringify(`${context.fixture.root}/sample.md`)}))`
      );
      await context.webview({
        code: "page.body.dataset.hot",
        expected: "preview-v1"
      });
      await edit({
        context,
        name: "entrypoints/hot.preview.ts",
        from: "preview-v1",
        to: "preview-v2"
      });
      await context.webview({
        code: "page.body.dataset.hot",
        expected: "preview-v2"
      });
    }
  }
];

export const fileCases = [...files, ...sides, ...previews];
