// An open `defineQuickPick` or `defineInputBox` box over a swap: the same box, with what the user typed in it
import type { Case, Context } from "#matrix/cases/context.ts";

const TYPED = "typed";
const WIDGET = `document.querySelector(".quick-input-widget")`;
const INPUT = `${WIDGET}?.querySelector(".quick-input-box input")`;

/** Types into the open box as the user would, selects a part, and counts every time the widget hides from here on. */
const TYPE = `(() => {
  const widget = ${WIDGET};
  const input = ${INPUT};
  input.value = "${TYPED}";
  input.dispatchEvent(new Event("input"));
  input.setSelectionRange(1, 3);
  window.matrixHides = 0;
  window.matrixHidden?.disconnect();
  window.matrixHidden = new MutationObserver(() => {
    if (widget.style.display === "none") window.matrixHides++;
  });
  window.matrixHidden.observe(widget, { attributes: true, attributeFilter: ["style"] });
  return "${TYPED}";
})()`;

const SHOWN = `(() => {
  const input = ${INPUT};
  const title = ${WIDGET}?.querySelector(".quick-input-title")?.textContent;
  return \`title \${title}, value \${input?.value}, selection \${input?.selectionStart}-\${input?.selectionEnd}, hides \${window.matrixHides}\`;
})()`;

interface BoxCase {
  define: "defineQuickPick" | "defineInputBox";
  setUp: "onQuickPick" | "onInputBox";
  /** What the set-up does for this kind alone. */
  body: string;
}

function sourceOf({ define, setUp, body }: BoxCase) {
  return `import { ${define} } from "vscode-svelte/entrypoints";

const VERSION = "box-v1";

export default ${define}({
  command: "hot.${define}",
  ${setUp}(box) {
    const accepts = ((globalThis as any)["${define}"] ??= [] as string[]);
    box.title = VERSION;
    box.ignoreFocusOut = true;
    ${body}
    box.onDidAccept(() => accepts.push(VERSION + " " + box.value));
  }
});
`;
}

async function accepted({ context, define }: { context: Context; define: string }) {
  await context.ask(`await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem")`);
  // The whole list: one handler ran, once
  await context.host({
    code: `return "accepts " + JSON.stringify(globalThis["${define}"]) + "."`,
    expected: `accepts [\\"box-v2 ${TYPED}\\"].`
  });
}

function boxCase(made: BoxCase) {
  const { define } = made;
  const name = `entrypoints/${define.toLowerCase()}.ts`;
  const command = `hot.${define}`;
  return {
    change: `${define}: an open box takes the swapped code`,
    async run(context) {
      await context.fixture.write({
        name,
        text: sourceOf(made)
      });
      // Once only: every run opens a box
      await context.host({
        code: `if (!(await vscode.commands.getCommands()).includes("${command}")) return "not registered";
          await vscode.commands.executeCommand("${command}");
          return "opened";`,
        expected: "opened"
      });
      await context.workbench({
        code: SHOWN,
        expected: "title box-v1"
      });
      await context.tools.workbench(TYPE);
      await context.fixture.edit({
        name,
        from: "box-v1",
        to: "box-v2"
      });
      await context.workbench({
        code: SHOWN,
        expected: `title box-v2, value ${TYPED}, selection 1-3, hides 0`
      });
      await accepted({
        context,
        define
      });
      await context.ask(`await vscode.commands.executeCommand("workbench.action.closeQuickOpen")`);
      await context.fixture.remove(name);
    }
  } satisfies Case;
}

export const boxCases = [
  boxCase({
    define: "defineQuickPick",
    setUp: "onQuickPick",
    body: `box.items = [{ label: "${TYPED} row " + VERSION }];`
  }),
  boxCase({
    define: "defineInputBox",
    setUp: "onInputBox",
    body: `box.prompt = VERSION;`
  })
];
