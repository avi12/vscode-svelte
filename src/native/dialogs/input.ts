// An input box that validates while the user types, and may take a moment to decide
import { InputBoxValidationSeverity, window } from "vscode";
import type { CancellationToken } from "vscode";

import { Severity } from "#native/common/severity.ts";

/** What validation says about the text so far: nothing, a message that blocks the answer, or one that only advises. */
export type Validation =
  | undefined
  | string
  | {
      message: string;
      severity: Severity;
    };

/** What {@link askText} works on. */
export interface TextQuestion {
  title?: string;
  prompt?: string;
  placeholder?: string;
  value?: string;
  password?: boolean;
  /** The step of a flow of several inputs, which VS Code shows beside the title. */
  step?: {
    number: number;
    of: number;
  };
  ignoreFocusOut?: boolean;
  /** Called as the text changes; an answer that arrives after newer text is dropped. */
  validate?(text: string): Validation | PromiseLike<Validation>;
  /** Closes the input box when cancelled. */
  token?: CancellationToken;
}

const SEVERITY = {
  [Severity.ERROR]: InputBoxValidationSeverity.Error,
  [Severity.WARNING]: InputBoxValidationSeverity.Warning,
  [Severity.INFO]: InputBoxValidationSeverity.Info
} as const;

/** Asks for a line of text; resolves with it, `undefined` when dismissed. An answer with an error is not accepted. */
export function askText({
  title,
  prompt,
  placeholder,
  value,
  password,
  step,
  ignoreFocusOut,
  validate,
  token
}: TextQuestion) {
  const box = window.createInputBox();
  Object.assign(box, {
    ...(title === undefined ? {} : { title }),
    ...(prompt === undefined ? {} : { prompt }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(value === undefined ? {} : { value }),
    ...(password === undefined ? {} : { password }),
    ...(step === undefined
      ? {}
      : {
          step: step.number,
          totalSteps: step.of
        }),
    ...(ignoreFocusOut === undefined ? {} : { ignoreFocusOut })
  });
  return new Promise<string | undefined>(resolve => {
    let accepted: string | undefined;
    let isBlocked = false;
    let latest = 0;

    async function check(text: string) {
      const asked = ++latest;
      box.busy = validate !== undefined;
      const result = await validate?.(text);
      if (asked !== latest) {
        return;
      }

      box.busy = false;
      const found =
        typeof result === "string"
          ? {
              message: result,
              severity: Severity.ERROR
            }
          : result;
      isBlocked = found?.severity === Severity.ERROR;
      box.validationMessage =
        found === undefined
          ? undefined
          : {
              message: found.message,
              severity: SEVERITY[found.severity]
            };
    }

    const listeners = [
      box.onDidChangeValue(text => check(text)),
      box.onDidAccept(async () => {
        await check(box.value);

        if (!isBlocked) {
          accepted = box.value;
          box.hide();
        }
      }),
      token?.onCancellationRequested(() => box.hide()),
      box.onDidHide(() => {
        for (const listener of listeners) {
          listener?.dispose();
        }

        box.dispose();
        resolve(accepted);
      })
    ];
    box.show();
  });
}
