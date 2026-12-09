// A change of each kind of host entrypoint
import type { Case, Context } from "#matrix/cases/context.ts";
import { DIAGNOSTICS, HELLO, HOVER, SIDEBAR, state, STATUS_BAR } from "#matrix/cases/reads.ts";
import { COMMAND, FIXTURE } from "#matrix/fixtures/ids.ts";

import { edit, run, versioned } from "./shared.ts";

/** The tabs that hold a webview. Others stay: closing an unsaved one would ask the user. */
const PAGE_TABS = `vscode.window.tabGroups.all.flatMap(group => group.tabs)
  .filter(tab => tab.input instanceof vscode.TabInputWebview || tab.input instanceof vscode.TabInputCustom)`;

/** Closes every page. */
async function closePages(context: Context) {
  await context.ask(`await vscode.window.tabGroups.close(${PAGE_TABS})`);
  await context.host({
    code: `return \`pages \${${PAGE_TABS}.length}\``,
    expected: "pages 0"
  });
}

/** Edits the code of an open page, which takes the new one in the document it has. */
async function takesInPlace({
  context,
  name,
  version,
  open
}: {
  context: Context;
  name: string;
  /** What the page shows before its version number. */
  version: string;
  open: () => Promise<unknown>;
}) {
  const shown = { code: "page.body.textContent" };
  await closePages(context);
  await open();
  await context.webview({
    ...shown,
    expected: `${version}-v1`
  });
  await context.tools.webviews(`page.body ? (page.defaultView.matrixMark = "kept") : undefined`);
  await edit({
    context,
    name,
    from: `${version}-v1`,
    to: `${version}-v2`
  });
  // The page takes its new version in the document it has
  await open();
  await context.webview({
    ...shown,
    expected: `${version}-v2`
  });
  await context.webview({
    code: "page.defaultView.matrixMark",
    expected: "kept"
  });
}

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
    change: "webview panel command (the open panel takes its page in place)",
    run: context =>
      takesInPlace({
        context,
        name: "entrypoints/panel.ts",
        version: "panel",
        open: () => context.ask(run(COMMAND.PANEL))
      })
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
    change: "custom editor provider (the open editor takes its page in place)",
    async run(context) {
      await context.fixture.write({
        name: "sample.hotx",
        text: "x"
      });
      await takesInPlace({
        context,
        name: "entrypoints/editor.ts",
        version: "editor",
        open: () =>
          context.ask(
            `await vscode.commands.executeCommand("vscode.openWith",
        vscode.Uri.file(${JSON.stringify(`${context.fixture.root}/sample.hotx`)}), "${FIXTURE.EDITOR_VIEW}")`
          )
      });
    }
  }
];

export const kindCases = kinds;
