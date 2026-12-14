// The extension's settings, declared once: `build` and `dev` write them into `contributes.configuration`, and reading
// them is typed by the same schemas
import type * as z from "zod";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/** Each setting's schema, which has a default; `.describe()` is what the Settings editor shows. */
export type SettingsShape = Record<string, z.ZodType>;

/** The part of VS Code's `WorkspaceConfiguration` that reading takes. */
export interface ConfigurationReader {
  get(key: string): unknown;
}

type SettingsValues<Shape extends SettingsShape> = { [Name in keyof Shape]: z.output<Shape[Name]> };

function assertShape<Shape extends SettingsShape>(_values: object): asserts _values is SettingsValues<Shape> {}

/**
 * An entrypoint that declares the settings `<section>.<name>`. Read them with
 * `settings.read(workspace.getConfiguration(settings.section))`.
 */
export function defineSettings<Shape extends SettingsShape>({
  section,
  schema: shape
}: {
  section: string;
  schema: Shape;
}) {
  return {
    kind: EntrypointKind.SETTINGS,
    section,
    shape,
    /** Each setting's value; a value its schema refuses, as a hand-edited one may be, reads as the default. */
    read(configuration: ConfigurationReader) {
      const values = Object.entries(shape).map(([name, schema]) => {
        const parsed = schema.safeParse(configuration.get(name));
        return [name, parsed.success ? parsed.data : schema.parse(undefined)];
      });
      const read: Record<string, unknown> = Object.fromEntries(values);
      // The entries are the shape's own, each parsed by its schema
      assertShape<Shape>(read);
      return read;
    }
  } as const;
}

/** What {@link defineSettings} returns, whatever its shape. */
export interface SettingsEntrypoint {
  kind: typeof EntrypointKind.SETTINGS;
  section: string;
  shape: SettingsShape;
}
