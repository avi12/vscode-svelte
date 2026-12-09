// VS Code's API, which only the extension host has

import type * as vscodeTypes from "vscode";

/** Required from inside the extension, as VS Code answers by the requiring file's path. */
export function vscodeModule() {
  const found: typeof vscodeTypes = require("vscode");
  return found;
}
