// A change of each kind of host entrypoint
import type { Case } from "#matrix/cases/context.ts";
import { DIAGNOSTICS, HELLO, HOVER, SIDEBAR, state, STATUS_BAR } from "#matrix/cases/reads.ts";
import { COMMAND, FIXTURE } from "#matrix/fixtures/ids.ts";

import { edit, run, versioned } from "./shared.ts";

const kinds: Case[] = [
  versioned({
    change: "command's shared module",
    file: "utils/shared.ts",
    from: "shared-v1",
    code: HELLO
  }),
  versioned({
    change: "command entrypoint",
    file: "entrypoints/hello.ts",
    from: "hello-v1",
    code: HELLO
  }),
  versioned({
    change: "language feature (hover)",
    file: "entrypoints/hover.ts",
    from: "hover-v1",
    code: HOVER
  }),
  {
    change: "status bar item",
    async run(context) {
      await edit({
        context,
        name: "entrypoints/status.ts",
        from: "status-v1",
        to: "status-v2"
      });
      await context.workbench({
        code: STATUS_BAR,
        expected: "status-v2"
      });
    }
  },
  {
    change: "terminal (the open one stays)",
    async run(context) {
      await context.ask(run(COMMAND.TERMINAL));
      const names = "return vscode.window.terminals.map(found => found.creationOptions.name)";
      await context.host({
        code: names,
        expected: "terminal-v1"
      });
      await edit({
        context,
        name: "entrypoints/terminal.ts",
        from: "terminal-v1",
        to: "terminal-v2"
      });
      await context.host({
        code: names,
        expected: "terminal-v1"
      });
      await context.host({
        code: `for (const found of vscode.window.terminals) found.dispose();
          await new Promise(resolve => setTimeout(resolve, 500));
          await vscode.commands.executeCommand("${COMMAND.TERMINAL}");
          ${names}`,
        expected: "terminal-v2"
      });
    }
  },
  versioned({
    change: "diagnostic collection",
    file: "entrypoints/diagnostics.ts",
    from: "diagnostic-v1",
    code: DIAGNOSTICS
  }),
  versioned({
    change: "test controller",
    file: "entrypoints/controller.ts",
    from: "test-v1",
    code: state("testLabel")
  }),
  {
    change: "tree data provider",
    async run(context) {
      await context.ask(run(`${FIXTURE.TREE_VIEW}.focus`));
      await context.workbench({
        code: SIDEBAR,
        expected: "tree-v1"
      });
      await edit({
        context,
        name: "entrypoints/tree.ts",
        from: "tree-v1",
        to: "tree-v2"
      });
      await context.workbench({
        code: SIDEBAR,
        expected: "tree-v2"
      });
    }
  },
  {
    change: "webview panel command",
    async run(context) {
      await edit({
        context,
        name: "entrypoints/panel.ts",
        from: "panel-v1",
        to: "panel-v2"
      });
      await context.ask(run(COMMAND.PANEL));
      await context.webview({
        code: "page.body.textContent",
        expected: "panel-v2"
      });
    }
  },
  {
    change: "request handler",
    async run(context) {
      await edit({
        context,
        name: "entrypoints/request.ts",
        from: "response-v1",
        to: "response-v2"
      });
      await context.host({
        code: `await vscode.commands.executeCommand("${COMMAND.REQUEST}", "${context.server.origin}");
          return globalThis.hotFixture?.response`,
        expected: "response-v2"
      });
    }
  },
  {
    change: "custom editor provider",
    async run(context) {
      await context.fixture.write({
        name: "sample.hotx",
        text: "x"
      });
      await context.ask(
        `await vscode.commands.executeCommand("vscode.openWith",
        vscode.Uri.file(${JSON.stringify(`${context.fixture.root}/sample.hotx`)}), "${FIXTURE.EDITOR_VIEW}")`
      );
      await context.webview({
        code: "page.body.textContent",
        expected: "editor-v1"
      });
      await edit({
        context,
        name: "entrypoints/editor.ts",
        from: "editor-v1",
        to: "editor-v2"
      });
      await context.webview({
        code: "page.body.textContent",
        expected: "editor-v2"
      });
    }
  }
];

export const kindCases = kinds;
