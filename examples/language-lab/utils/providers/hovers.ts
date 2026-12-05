import { Hover, MarkdownString } from "vscode";
import type { HoverProvider, Position, TextDocument } from "vscode";

import { flagAt } from "@/utils/document-flags.ts";
import { KNOWN_FLAGS } from "@/utils/flags.ts";

/** Describes the known flag under the pointer. */
export const hoverProvider: HoverProvider = {
  provideHover(document: TextDocument, position: Position) {
    const flag = flagAt({
      document,
      line: position.line
    });
    if (flag === undefined || !flag.nameRange.contains(position)) {
      return undefined;
    }

    const description = KNOWN_FLAGS.get(flag.name);
    if (description === undefined) {
      return undefined;
    }

    return new Hover(new MarkdownString(`**${flag.name}**\n\n${description}`), flag.nameRange);
  }
};
