// The box of a `define*` quick pick or input box. While developing it outlives its code: each version sets it up through
// a view of its own, which a hot swap revokes, so the old listeners are gone and the old code changes nothing anymore.

/** Where the live API's `window` offers a box that can stay open over a swap. */
import type * as vscodeTypes from "vscode";

export const DEFINED_BOX = Symbol.for("vscode-svelte.definedBox");

/** The functions of `window` that make a box. */
export type BoxKind = "createQuickPick" | "createInputBox";

/**
 *
 */
export interface DefinedBox<Box> {
  /** What the set-up gets */
  box: Box;
  /** The registration that opened it is disposed */
  withdraw: () => void;
}

/**
 *
 */
export function openDefinedBox({ vscode, kind }: { vscode: typeof vscodeTypes; kind: BoxKind }) {
  const window = vscode.window as any;
  if (window[DEFINED_BOX]) {
    return window[DEFINED_BOX](kind);
  }

  const box = window[kind]();
  return {
    box,
    withdraw: () => box.dispose()
  };
}
