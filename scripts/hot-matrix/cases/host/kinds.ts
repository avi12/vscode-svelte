// A change of each kind of host entrypoint
import type { Case, Context } from "#matrix/cases/context.ts";
import { pendingPage } from "#matrix/cases/pending.ts";
import { DIAGNOSTICS, HELLO, HOVER, SIDEBAR, state, STATUS_BAR } from "#matrix/cases/reads.ts";
import { COMMAND, FIXTURE } from "#matrix/fixtures/ids.ts";

import { edit, run, versioned } from "./shared.ts";

/** The tabs that hold a webview. Others stay: closing an unsaved one would ask the user. */
const PAGE_TABS = `vscode.window.tabGroups.all.flatMap(group => group.tabs)
  .filter(tab => tab.input instanceof vscode.TabInputWebview || tab.input instanceof vscode.TabInputCustom)`;

/** Closes every page, and with it what a swap left pending. */
async function closePages(context: Context) {
  await context.ask(`await vscode.window.tabGroups.close(${PAGE_TABS})`);
  await context.host({
    code: `return \`pages \${${PAGE_TABS}.length}\``,
    expected: "pages 0"
  });
}

/**
 * Edits the code of an open page: the page stays as it is and the new one is said to be pending, until the user closes
 * it and `open`s it again.
 */
async function pendsUntilReopened({
  context,
  name,
  viewType,
  version,
  open
}: {
  context: Context;
  name: string;
  viewType: string;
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
  const pending = await pendingPage({
    log: context.log,
    viewType
  });
  await edit({
    context,
    name,
    from: `${version}-v1`,
    to: `${version}-v2`
  });
  // Asking for it again reaches the same page, which is not written over either
  await open();
  await pending();
  await context.webview({
    ...shown,
    expected: `${version}-v1`
  });
  await closePages(context);
  await open();
  await context.webview({
    ...shown,
    expected: `${version}-v2`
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
    change: "webview panel command (the open panel keeps its page)",
    run: context =>
      pendsUntilReopened({
        context,
        name: "entrypoints/panel.ts",
        viewType: FIXTURE.PANEL_VIEW,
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
    change: "custom editor provider (the open editor keeps its page)",
    async run(context) {
      await context.fixture.write({
        name: "sample.hotx",
        text: "x"
      });
      await pendsUntilReopened({
        context,
        name: "entrypoints/editor.ts",
        viewType: FIXTURE.EDITOR_VIEW,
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
