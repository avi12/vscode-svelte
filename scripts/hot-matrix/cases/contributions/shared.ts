// What the contribution cases read and change the same way
import type { Case, Context, Path } from "#matrix/cases/context.ts";
import { textOf } from "#matrix/cases/reads.ts";
import { FIXTURE } from "#matrix/fixtures/ids.ts";

/** What the extension host holds as the contributions of one kind, over every companion. */
export function contributed(key: string) {
  return `return vscode.extensions.all.filter(found => found.id.startsWith("${FIXTURE.ID}-hot-"))
  .flatMap(found => found.packageJSON.contributes["${key}"] ?? [])`;
}

/** A contribution changed in the manifest, read back from what VS Code holds. */
export function declared({ change, key, path, value }: { change: string; key: string; path: Path; value: unknown }) {
  return {
    change,
    async run(context) {
      await context.fixture.set({
        path,
        value
      });
      await context.host({
        code: contributed(key),
        expected: "-v2"
      });
    }
  } satisfies Case;
}

export async function palette({ context, title }: { context: Context; title: string }) {
  await context.ask(`await vscode.commands.executeCommand("workbench.action.quickOpen", ">${title}")`);
  await context.workbench({
    code: textOf(".quick-input-list .monaco-list-row"),
    expected: title
  });
  await context.ask(`await vscode.commands.executeCommand("workbench.action.closeQuickOpen")`);
}

export function showPageView(context: Context) {
  return context.ask(`await vscode.commands.executeCommand("${FIXTURE.PAGE_VIEW}.focus")`);
}
