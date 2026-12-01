import { Range } from "vscode";
import type { TextDocument } from "vscode";

import { parseFlag } from "./flags.ts";

/** The flag a line of `document` sets, with its parts as ranges. */
export function flagAt({ document, line }: { document: TextDocument; line: number }) {
  const flag = parseFlag(document.lineAt(line).text);
  if (flag === undefined) {
    return undefined;
  }

  const { name, value, nameSpan, valueSpan } = flag;
  return {
    line,
    name,
    value,
    nameRange: new Range(line, nameSpan[0], line, nameSpan[1]),
    valueRange: new Range(line, valueSpan[0], line, valueSpan[1])
  };
}

/** Every flag `document` sets, in order. */
export function flagsOf(document: TextDocument) {
  return Array.from({ length: document.lineCount }, (_, line) =>
    flagAt({
      document,
      line
    })
  ).filter(flag => flag !== undefined);
}
