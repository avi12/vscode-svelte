// Calls and subscriptions a page holds on its host, over edits of the host and of the page
import type { Case, Context } from "#matrix/cases/context.ts";
import { element } from "#matrix/cases/reads.ts";
import { FIXTURE } from "#matrix/fixtures/ids.ts";

async function shown(context: Context) {
  await context.ask(`await vscode.commands.executeCommand("${FIXTURE.PAGE_VIEW}.focus")`);
  await context.webview({
    code: element("setting"),
    expected: ""
  });
}

/** Changes the setting and the stored value, and waits for the page to show both through its subscriptions. */
async function heard({ context, value }: { context: Context; value: string }) {
  await context.ask(
    `await vscode.workspace.getConfiguration("hot").update("greeting", "${value}", true);
    await vscode.commands.executeCommand("hot.web.store", "${value}")`
  );
  await context.webview({
    code: element("setting"),
    expected: value
  });
  await context.webview({
    code: element("stored"),
    expected: value
  });
}

/**
 * Clicks the page's button, which asks the host for `env.uiKind`, until the answer of its `calls`th call shows; it is
 * clicked again only once the last call has answered, so each call is counted once.
 */
async function askedUiKind({ context, calls }: { context: Context; calls: number }) {
  await context.webview({
    code: `(() => {
      const button = page.getElementById("ui-kind");
      const text = button?.textContent ?? "";
      if (button && text !== "asking" && Number(text.split("#")[1] ?? 0) < ${calls}) button.click();
      return button ? button.textContent : undefined;
    })()`,
    expected: `1#${calls}`
  });
}

/** Clicks a page button once and returns its text once it no longer reads "asking". */
function clicked(id: string) {
  return `(() => {
    const button = page.getElementById("${id}");
    if (!button) return undefined;
    if (button.textContent === "") button.click();
    return button.textContent;
  })()`;
}

/** The first row of the open quick pick. */
const PICKER_ROW = `document.querySelector(".quick-input-widget:not([style*='display: none']) .monaco-list-row")?.textContent`;

export const bridgeCases: Case[] = [
  {
    change: "page-bridge env, theme, file write, stat, watch and setting update in real VS Code",
    async run(context) {
      await shown(context);
      await context.webview({
        code: clicked("probe"),
        expected: "de|Visual Studio Code|number|13|true|refused"
      });
      await context.host({
        code: `return vscode.workspace.getConfiguration("hot").get("probe")`,
        expected: "probe-set"
      });
    }
  },
  {
    change: "page-bridge workspace folder pick answered in VS Code",
    async run(context) {
      await shown(context);
      // A click before the page listens is lost, and the picker opens only once the call has reached the host
      await context.webview({
        code: clicked("pick"),
        expected: "asking"
      });
      await context.workbench({
        code: PICKER_ROW,
        expected: "fixture"
      });
      await context.ask(`await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem")`);
      await context.webview({
        code: clicked("pick"),
        expected: "fixture"
      });
    }
  },
  {
    change: "a page-bridge call of env.uiKind before and after a host swap",
    async run(context) {
      await shown(context);
      await askedUiKind({
        context,
        calls: 1
      });
      await context.fixture.edit({
        name: "entrypoints/page/index.ts",
        from: "bridge-v1",
        to: "bridge-v3"
      });
      await context.workbench({
        code: `[...document.querySelectorAll(".part.sidebar .pane-header")].map(found => found.textContent).join()`,
        expected: "bridge-v3"
      });
      await askedUiKind({
        context,
        calls: 2
      });
      // The later cases edit from the first version
      await context.fixture.edit({
        name: "entrypoints/page/index.ts",
        from: "bridge-v3",
        to: "bridge-v1"
      });
    }
  },
  {
    change: "page-bridge calls and subscriptions over a host edit",
    async run(context) {
      await shown(context);
      await heard({
        context,
        value: "heard-before"
      });
      await context.fixture.edit({
        name: "entrypoints/page/index.ts",
        from: "bridge-v1",
        to: "bridge-v2"
      });
      await context.workbench({
        code: `[...document.querySelectorAll(".part.sidebar .pane-header")].map(found => found.textContent).join()`,
        expected: "bridge-v2"
      });
      await heard({
        context,
        value: "heard-after-host"
      });
    }
  },
  {
    change: "page code that subscribes through the page bridge",
    async run(context) {
      await shown(context);
      await context.fixture.edit({
        name: "entrypoints/page/App.svelte",
        from: "bridged-v1",
        to: "bridged-v2"
      });
      await context.webview({
        code: element("bridged"),
        expected: "bridged-v2"
      });
      await heard({
        context,
        value: "heard-after-page"
      });
    }
  }
];
