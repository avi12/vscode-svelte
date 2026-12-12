// Where a line's gutter content is pressed, since VS Code has no click on the gutter: a popup on hover with a link per
// action, an optional CodeLens per action, and a command that runs one action or picks among a line's actions (the
// line number's right-click menu calls it). The markers and the text column share it
import type * as vscodeTypes from "vscode";
import type { Disposable, DocumentSelector, TextDocument } from "vscode";

import type { GutterClick, LineMarker } from "#entrypoint/gutter/markers.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

import type { GutterAction } from "./actions.ts";
import { commandLink, popupMarkdown } from "./actions.ts";

/** What one line shows and offers. */
export interface GutterLine {
  texts: readonly Pick<LineMarker, "tooltip" | "popup">[];
  actions: readonly GutterAction[];
}

/** The lines of a document that show something, by line from zero. */
export type GutterLines = ReadonlyMap<number, GutterLine>;

// The arguments a popup link or a CodeLens passes, and the one the line number's menu passes
const isLinkArguments = lazyGuard(z => z.tuple([z.string(), z.number(), z.number()]));
const isLineNumberArgument = lazyGuard(z =>
  z.object({
    lineNumber: z.number(),
    uri: z.unknown()
  })
);
const ALL_FILES = { pattern: "**" };

let surfaces = 0;

/** The surfaces of one entrypoint. */
export interface GutterSurface extends Disposable {
  /** Has the CodeLenses asked again, once new lines were drawn. */
  linesChanged(): void;
}

/**
 * Opens the surfaces of one entrypoint.
 *
 * @example
 * const surface = gutterSurface({ vscode, selector, linesOf: doc => tracker.answerOf(doc), hasCodeLens: true });
 * context.subscriptions.push(surface);
 */
export function gutterSurface({
  vscode,
  selector = ALL_FILES,
  linesOf,
  hasCodeLens = false,
  lineMenuCommand
}: {
  vscode: typeof vscodeTypes;
  selector?: DocumentSelector | undefined;
  linesOf: (document: TextDocument) => GutterLines | undefined;
  hasCodeLens?: boolean | undefined;
  lineMenuCommand?: string | undefined;
}) {
  surfaces += 1;
  const command = `vscode-svelte.gutter.${surfaces}`;
  const lensChanged = new vscode.EventEmitter<void>();

  function documentOf(uri: string) {
    return vscode.workspace.textDocuments.find(document => document.uri.toString() === uri);
  }

  async function run({ document, line, index }: { document: TextDocument; line: number; index?: number }) {
    const actions = linesOf(document)?.get(line)?.actions ?? [];
    const click: GutterClick = {
      document,
      line
    };
    if (index !== undefined) {
      await actions[index]?.run(click);
      return;
    }

    const [only, ...others] = actions;
    if (only && others.length === 0) {
      await only.run(click);
      return;
    }

    const picked = await vscode.window.showQuickPick(
      actions.map(action => ({
        label: action.title,
        action
      })),
      { placeHolder: `Line ${line + 1}` }
    );
    await picked?.action.run(click);
  }

  async function runFromLink(...args: unknown[]) {
    if (!isLinkArguments(args)) {
      return;
    }

    const [uri, line, index] = args;
    const document = documentOf(uri);
    if (document) {
      await run({
        document,
        line,
        index
      });
    }
  }

  async function runFromLineNumber(argument: unknown) {
    const document = vscode.window.activeTextEditor?.document;
    if (!document) {
      return;
    }

    // The menu passes the line from one; the active editor's caret serves a call from the palette
    const line = isLineNumberArgument(argument)
      ? argument.lineNumber - 1
      : (vscode.window.activeTextEditor?.selection.active.line ?? 0);
    await run({
      document,
      line
    });
  }

  function linkOf({ document, line }: { document: TextDocument; line: number }) {
    return (index: number) =>
      commandLink({
        command,
        uri: document.uri.toString(),
        line,
        index
      });
  }

  const registrations: Disposable[] = [
    lensChanged,
    vscode.commands.registerCommand(command, runFromLink),
    vscode.languages.registerHoverProvider(selector, {
      provideHover(document, position) {
        const shown = linesOf(document)?.get(position.line);
        if (!shown) {
          return undefined;
        }

        const markdown = new vscode.MarkdownString(
          popupMarkdown({
            markers: shown.texts,
            actions: shown.actions,
            linkOf: linkOf({
              document,
              line: position.line
            })
          })
        );
        markdown.isTrusted = { enabledCommands: [command] };
        markdown.supportThemeIcons = true;
        return new vscode.Hover(markdown, document.lineAt(position.line).range);
      }
    })
  ];
  if (lineMenuCommand !== undefined) {
    registrations.push(vscode.commands.registerCommand(lineMenuCommand, runFromLineNumber));
  }

  if (hasCodeLens) {
    registrations.push(
      vscode.languages.registerCodeLensProvider(selector, {
        onDidChangeCodeLenses: lensChanged.event,
        provideCodeLenses(document) {
          const lines = [...(linesOf(document) ?? new Map<number, GutterLine>())];
          return lines.flatMap(([line, { actions }]) =>
            actions.map(
              (action, index) =>
                new vscode.CodeLens(document.lineAt(line).range, {
                  title: action.title,
                  command,
                  arguments: [document.uri.toString(), line, index]
                })
            )
          );
        }
      })
    );
  }

  return {
    dispose() {
      for (const registration of registrations) {
        registration.dispose();
      }
    },
    linesChanged: () => lensChanged.fire()
  } satisfies GutterSurface;
}
