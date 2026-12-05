// The expressions the cases read what runs with
import { COMMAND, FIXTURE } from "#matrix/fixtures/ids.ts";

export const HELLO = `return vscode.commands.executeCommand("${COMMAND.HELLO}")`;

/** Opens a document of the fixture's language, once, and runs `body` with it. */
function withDocument(body: string) {
  return `const document = globalThis.matrixDocument ??= await vscode.workspace.openTextDocument({ language: "${FIXTURE.LANGUAGE}", content: "word " });
  ${body}`;
}

export const HOVER = withDocument(
  `const found = await vscode.commands.executeCommand("vscode.executeHoverProvider", document.uri, new vscode.Position(0, 1));
  return found.flatMap(hover => hover.contents.map(content => content.value ?? content));`
);

export const COMPLETIONS = withDocument(
  `const found = await vscode.commands.executeCommand("vscode.executeCompletionItemProvider", document.uri, new vscode.Position(0, 5));
  return found.items.map(item => item.label.label ?? item.label).filter(label => String(label).startsWith("snippet"));`
);

export const DIAGNOSTICS = `return vscode.languages.getDiagnostics(vscode.Uri.parse("untitled:hot-diagnostics")).map(found => found.message)`;

/** The version `mark` last said ran under `name`. */
export function marked(name: string) {
  return `return globalThis.hotMarks?.["${name}"]`;
}

export function state(key: string) {
  return `return globalThis.hotFixture?.["${key}"]`;
}

export function textOf(selector: string) {
  return `[...document.querySelectorAll(${JSON.stringify(selector)})].map(element => element.textContent).join("|")`;
}

export const SIDEBAR = textOf(".part.sidebar .title, .part.sidebar .pane-header, .part.sidebar .monaco-list-row");
export const STATUS_BAR = textOf(".part.statusbar .statusbar-item");

/** A computed style of the workbench. */
export function variable(name: string) {
  return `getComputedStyle(document.querySelector(".monaco-workbench")).getPropertyValue(${JSON.stringify(name)})`;
}

/** The text of an element of a page, by its id. */
export function element(id: string) {
  return `page.getElementById(${JSON.stringify(id)})?.textContent`;
}

/** Matches of `pattern`, a regular expression literal, in the rules of the workbench's style sheets. */
export function styles(pattern: string) {
  return `[...document.styleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText))
    .concat([...document.querySelectorAll("style")].map(found => found.textContent))
    .flatMap(text => text.match(${pattern}) ?? []).join("|")`;
}

/** Whether what `code` answers differs from `before`: `"changed"`, else what it answers. */
export function changedFrom({ code, before }: { code: string; before: unknown }) {
  return `(() => { const now = ${code}; return now && now !== ${JSON.stringify(before)} ? "changed" : now; })()`;
}
