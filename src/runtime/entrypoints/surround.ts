// Offers "Surround with <Component>" for a selection: a code action of kind `refactor.rewrite.surround`. The edit
// wraps the selection in the component; a selection over several lines puts the tags on their own lines at its indent
import type { CodeAction, Position, Range, TextDocument } from "vscode";

import type { SurroundComponent } from "#entrypoint/registrations/surround.ts";

import type { Register } from "./registrations.ts";
import { importInsert } from "./surround-import.ts";

const DEFAULT_SELECTOR = [{ language: "svelte" }];
const SURROUND_KIND = "surround";
const SPACES_PER_LEVEL = "  ";
const TAB = "\t";
const WINDOWS_EOL = 2;

function componentOf(component: SurroundComponent) {
  const { name, attributes, label, importFrom, isDefaultImport } =
    typeof component === "string" ? ({ name: component } as const) : component;
  return {
    importFrom,
    isDefaultImport,
    open: attributes ? `${name} ${attributes}` : name,
    name,
    title: label ?? `Surround with ${name}`
  };
}

/** The text that replaces `range`: the selection, wrapped in the component. */
function wrapped({
  document,
  range,
  component: { open, name }
}: {
  document: TextDocument;
  range: Range;
  component: ReturnType<typeof componentOf>;
}) {
  const text = document.getText(range);
  if (range.isSingleLine) {
    return `<${open}>${text}</${name}>`;
  }

  const eol = document.eol === WINDOWS_EOL ? "\r\n" : "\n";
  const indent = /^\s*/.exec(document.lineAt(range.start.line).text)?.[0] ?? "";
  const unit = indent.includes(TAB) ? TAB : SPACES_PER_LEVEL;
  const [first = "", ...rest] = text.split(/\r?\n/);
  const content = [
    `${indent}${unit}${first.trimStart()}`,
    ...rest.map(line => (line.trim() ? `${unit}${line}` : line))
  ].join(eol);
  return `<${open}>${eol}${content}${eol}${indent}</${name}>`;
}

/** The range to replace: a selection that starts in the indent, or ends at a line start, is trimmed to the text. */
function trimmed({ document, range }: { document: TextDocument; range: Range }) {
  const { start, end } = range;
  const isAtLineStart = end.character === 0 && end.line > start.line;
  const lineEnd: Position = document.lineAt(isAtLineStart ? end.line - 1 : end.line).range.end;
  const { text } = document.lineAt(start.line);
  const isInIndent = !text.slice(0, start.character).trim();
  const trimmedStart = isInIndent ? start.with(start.line, /^\s*/.exec(text)?.[0].length ?? 0) : start;
  return range.with(trimmedStart, isAtLineStart ? lineEnd : end);
}

/** Registers an entrypoint that offers to surround the selection with a component. */
export function surround({
  vscode,
  definition: { selector = DEFAULT_SELECTOR, components, insertImport },
  context
}: Parameters<Register<"surround">>[0]) {
  const kind = vscode.CodeActionKind.RefactorRewrite.append(SURROUND_KIND);

  function actionOf({
    document,
    range,
    component
  }: {
    document: TextDocument;
    range: Range;
    component: SurroundComponent;
  }) {
    const made = componentOf(component);
    const action: CodeAction = new vscode.CodeAction(made.title, kind);
    action.edit = new vscode.WorkspaceEdit();
    action.edit.replace(
      document.uri,
      range,
      wrapped({
        document,
        range,
        component: made
      })
    );

    if (made.importFrom !== undefined) {
      const spec = {
        name: made.name,
        from: made.importFrom,
        isDefault: made.isDefaultImport
      };
      // The extension's own insert (a real parser's) is the only one used when it gives one
      const insert = insertImport
        ? insertImport(document, spec)
        : importInsert({
            text: document.getText(),
            eol: document.eol === WINDOWS_EOL ? "\r\n" : "\n",
            spec
          });
      if (insert) {
        action.edit.insert(document.uri, document.positionAt(insert.offset), insert.text);
      }
    }

    return action;
  }

  return vscode.languages.registerCodeActionsProvider(
    selector,
    {
      async provideCodeActions(document, selection, { only }) {
        const isWanted = !selection.isEmpty && (!only || only.contains(kind));
        if (!isWanted) {
          return [];
        }

        const range = trimmed({
          document,
          range: selection
        });
        const found = await components(document, {
          context,
          range
        });
        return found.map(component =>
          actionOf({
            document,
            range,
            component
          })
        );
      }
    },
    { providedCodeActionKinds: [kind] }
  );
}
