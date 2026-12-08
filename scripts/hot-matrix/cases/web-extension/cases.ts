// Changes while the extension runs in a real web worker extension host, with `vscode-dev --web`. Each works on what the
// ones before it left, so their order matters
import type { WebCase } from "./context.ts";
import { manifestCases } from "./manifest.ts";
import { moduleCases } from "./modules.ts";
import { runtimeCases } from "./runtime.ts";
import { scopeCases } from "./scopes.ts";
import { sideEntryCases } from "./side-entries.ts";
import { surfaceCases } from "./surfaces.ts";

export const webExtensionCases: WebCase[] = [
  ...moduleCases,
  ...runtimeCases,
  ...scopeCases,
  ...manifestCases,
  ...sideEntryCases,
  ...surfaceCases
];
