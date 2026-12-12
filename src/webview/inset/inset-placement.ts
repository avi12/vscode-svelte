// Where an inset goes among an editor's lines. No `vscode` import, so the line arithmetic is testable on its own

/** Which side of its lines an inset goes on. */
export const InsetPlacement = {
  /** Before the first of the lines. */
  ABOVE: "above",
  /** After the last of the lines. */
  BELOW: "below"
} as const;
/** `"above"` or `"below"`; {@link InsetPlacement} names both. */
export type InsetPlacement = (typeof InsetPlacement)[keyof typeof InsetPlacement];

/** The lines an inset goes beside: one zero-based line, or a span such as a `Range`, whose end line is in it. */
export type InsetLines =
  | number
  | {
      readonly start: { readonly line: number };
      readonly end: { readonly line: number };
    };

/**
 * The line `createWebviewTextEditorInset` takes. VS Code puts an inset below that zero-based line, so above a line is
 * below the one before it, and above line 0 is -1.
 */
export function insetLine({ lines, placement }: { lines: InsetLines; placement: InsetPlacement }) {
  const { start, end } = spanOf(lines);
  return placement === InsetPlacement.ABOVE ? start.line - 1 : end.line;
}

/** How many lines `lines` is. */
export function lineSpanLength(lines: InsetLines) {
  const { start, end } = spanOf(lines);
  return end.line - start.line + 1;
}

function spanOf(lines: InsetLines) {
  return typeof lines === "number"
    ? {
        start: {
          line: lines
        },
        end: {
          line: lines
        }
      }
    : lines;
}
