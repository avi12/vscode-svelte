// VS Code's own value classes, as the marshalling meets them
import type * as vscode from "vscode";

import type { ValueClasses } from "./marshal.ts";

/** Wraps the real module's `Uri`, `Position`, `Range`, `Selection` and `Location`. */
export function valueClassesOf(module: Pick<typeof vscode, "Location" | "Position" | "Range" | "Selection" | "Uri">) {
  function position({ line, character }: { line: number; character: number }) {
    return new module.Position(line, character);
  }

  function range({ start, end }: { start: vscode.Position; end: vscode.Position }) {
    return new module.Range(start, end);
  }

  return {
    uri: parts => module.Uri.from(parts),
    position: (line, character) => new module.Position(line, character),
    range: (start, end) =>
      range({
        start: position(start),
        end: position(end)
      }),
    selection: (anchor, active) => new module.Selection(position(anchor), position(active)),
    location: (uri, place) =>
      new module.Location(
        module.Uri.from(uri),
        range({
          start: position(place.start),
          end: position(place.end)
        })
      ),
    isPosition: (value): value is vscode.Position => value instanceof module.Position,
    isRange: (value): value is vscode.Range => value instanceof module.Range,
    isSelection: (value): value is vscode.Selection => value instanceof module.Selection,
    isLocation: (value): value is vscode.Location => value instanceof module.Location
  } satisfies ValueClasses;
}
