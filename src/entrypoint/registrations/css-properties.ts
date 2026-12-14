// The entrypoint that tells the framework which CSS custom properties an extension defines: the value each one
// resolves to is shown as an inlay hint before every `var()` that reads it
import type { ExtensionContext } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import { type FileTargets, selectorEntry } from "#entrypoint/targets.ts";
import type { CssCustomProperty } from "#runtime/shared/css-custom-properties/custom-property.generated.ts";

export type { CssCustomProperty } from "#runtime/shared/css-custom-properties/custom-property.generated.ts";

/** What `defineCssProperties` takes. */
export interface CssPropertiesRegistration extends FileTargets {
  /** The custom properties, or a function that lists them anew each time they are asked for. */
  properties: readonly CssCustomProperty[] | ((context: ExtensionContext) => readonly CssCustomProperty[]);
  /**
   * Whether the value of each property is shown before its `var()`, such as `4px` before `var(--corner-radius)`;
   * a function is asked on every request, so a setting switches it with no reload. On when not given.
   */
  hasValueHints?: boolean | ((context: ExtensionContext) => boolean);
}

/**
 * An entrypoint that lists the CSS custom properties an extension defines. Each `var()` of one of them gets its value
 * as an inlay hint, `light | dark` when the themes differ; a colour gets none, since its swatch shows it.
 *
 * @example
 * export default defineCssProperties({
 *   properties: [{ name: "--corner-radius", syntax: "<length>", light: "4px" }],
 *   hasValueHints: () => vscode.workspace.getConfiguration("myExtension").get("valueHints", true)
 * });
 */
export function defineCssProperties({ filePatterns, languages, ...registration }: CssPropertiesRegistration) {
  return {
    ...registration,
    ...selectorEntry({
      filePatterns,
      languages
    }),
    kind: EntrypointKind.CSS_PROPERTIES
  } as const;
}
