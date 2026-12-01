import {
  CancellationTokenSource,
  commands,
  Disposable,
  LanguageModelTextPart,
  LanguageModelToolResult,
  lm,
  window
} from "vscode";
import type { LanguageModelToolInvocationOptions } from "vscode";

import { answerFor } from "@/utils/checks/checks.ts";
import { CHECK_TOOL, COMMAND } from "@/utils/ids.ts";

/** The tool's input, as its `inputSchema` in package.json describes it. */
interface CheckInput {
  check: string;
}

/** Invokes the tool as a model would, so it can be tried without one. */
async function tryTool() {
  const check = await window.showInputBox({
    prompt: "A check to evaluate",
    value: "2 + 3 = 5"
  });
  if (check === undefined) {
    return;
  }

  const source = new CancellationTokenSource();
  const { content } = await lm.invokeTool(
    CHECK_TOOL,
    {
      input: {
        check
      },
      toolInvocationToken: undefined
    },
    source.token
  );
  source.dispose();
  const text = content.filter(part => part instanceof LanguageModelTextPart).map(part => part.value);
  await window.showInformationMessage(text.join("\n"));
}

/** A language model tool that agents can call, and a command that calls it. */
export function createCheckTool() {
  return Disposable.from(
    lm.registerTool(CHECK_TOOL, {
      invoke({ input }: LanguageModelToolInvocationOptions<CheckInput>) {
        return new LanguageModelToolResult([new LanguageModelTextPart(answerFor(input.check))]);
      }
    }),
    commands.registerCommand(COMMAND.TRY_TOOL, tryTool)
  );
}
