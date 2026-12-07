// The module formats the bundles are written in, as Vite names them
import { isEsModuleEntry } from "#shared/manifest/manifest.ts";

/** CommonJS for what Node loads, ES modules for what imports it, one script for the built-in Markdown preview. */
export const ModuleFormat = {
  ES: "es",
  CJS: "cjs",
  IIFE: "iife"
} as const;

/** One of {@link ModuleFormat}'s values. */
export type ModuleFormat = (typeof ModuleFormat)[keyof typeof ModuleFormat];

/** The format of what the Node extension host loads, which the manifest's `main` names. */
export function nodeFormatOf(main: string | undefined) {
  return main !== undefined && isEsModuleEntry(main) ? ModuleFormat.ES : ModuleFormat.CJS;
}
