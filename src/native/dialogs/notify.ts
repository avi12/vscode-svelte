// A notification with actions, whose answer is the value of the action pressed
import { window } from "vscode";

import { Severity } from "#native/common/severity.ts";

/** An action in the notification, with what the answer is when it is pressed. */
export interface NotificationAction<Value> {
  label: string;
  value: Value;
  /** The action the Escape key chooses in a modal notification. */
  isCloseAffordance?: boolean;
}

/** What {@link notify} works on. */
export interface Notification<Value> {
  severity: Severity;
  message: string;
  /** More text, shown in a modal notification. */
  detail?: string;
  /** A dialog that blocks the window until it is answered. */
  modal?: boolean;
  actions?: readonly NotificationAction<Value>[];
}

/** Shows a notification; resolves with the value of the action pressed, `undefined` when it was dismissed. */
export async function notify<Value = never>({ severity, message, detail, modal, actions = [] }: Notification<Value>) {
  const show = {
    [Severity.INFO]: window.showInformationMessage,
    [Severity.WARNING]: window.showWarningMessage,
    [Severity.ERROR]: window.showErrorMessage
  }[severity];
  const items = actions.map(({ label, isCloseAffordance }) => ({
    title: label,
    ...(isCloseAffordance === undefined ? {} : { isCloseAffordance })
  }));
  const options = {
    ...(detail === undefined ? {} : { detail }),
    ...(modal === undefined ? {} : { modal })
  };
  const pressed = await show(message, options, ...items);
  return actions.find(({ label }) => label === pressed?.title)?.value;
}
