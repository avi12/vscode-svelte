// The box of a `define*` quick pick or input box. While developing it outlives its code: each version sets it up through
// a view of its own, which a hot swap revokes, so the old listeners are gone and the old code changes nothing anymore.

import type * as vscodeTypes from "vscode";

/** Where the live API's `window` offers a box that can stay open over a swap. */
export const DEFINED_BOX = Symbol.for("vscode-svelte.definedBox");

/** The functions of `window` that make a box. */
export type BoxKind = "createQuickPick" | "createInputBox";

/** A box that a version sets up, and how it gives it back. */
export interface DefinedBox<Box> {
  /** What the set-up gets */
  box: Box;
  /** The registration that opened it is disposed */
  withdraw: () => void;
}

/** The box each of those functions makes. */
export interface Boxes {
  createQuickPick: vscodeTypes.QuickPick<vscodeTypes.QuickPickItem>;
  createInputBox: vscodeTypes.InputBox;
}

type OfferingWindow = typeof vscodeTypes.window & {
  [DEFINED_BOX]?: <Kind extends BoxKind>(kind: Kind) => DefinedBox<Boxes[Kind]>;
};

/** Opens the box of a `define*` command, one that can stay open over a swap where the window offers that. */
export function openDefinedBox<Kind extends BoxKind>({ vscode, kind }: { vscode: typeof vscodeTypes; kind: Kind }) {
  const window: OfferingWindow = vscode.window;
  if (window[DEFINED_BOX]) {
    return window[DEFINED_BOX](kind);
  }

  const makers: { [Each in BoxKind]: () => Boxes[Each] } = {
    createQuickPick: () => window.createQuickPick(),
    createInputBox: () => window.createInputBox()
  };
  const box = makers[kind]();
  return {
    box,
    withdraw: () => box.dispose()
  };
}
