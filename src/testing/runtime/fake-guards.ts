// What a value the fake `vscode` is handed turns out to be
import type * as vscode from "vscode";

/** Whether `value` is what `isTextDocument` names. */
export function isTextDocument(value: unknown): value is vscode.TextDocument {
  return typeof value === "object";
}

/** Whether `value` is what `isTextEditor` names. */
export function isTextEditor(value: unknown): value is vscode.CustomTextEditorProvider {
  return typeof value === "object" && value !== null && "resolveCustomTextEditor" in value;
}

/** Whether `value` is what `isReadonlyEditor` names. */
export function isReadonlyEditor(value: unknown): value is vscode.CustomReadonlyEditorProvider {
  return typeof value === "object" && value !== null && "openCustomDocument" in value;
}

/** Whether `value` is what `isEditableEditor` names. */
export function isEditableEditor(value: unknown): value is vscode.CustomEditorProvider {
  return isReadonlyEditor(value) && "saveCustomDocument" in value;
}
