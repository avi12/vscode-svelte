import type * as z from "zod";
import type { ZodMiniType } from "zod/mini";

/**
 * A type guard from a schema, for a value that is used as it is rather than as a parsed copy; takes `zod/mini`
 * schemas too, so code bundled into a webview page stays small
 */
export function createGuard<Schema extends z.ZodType | ZodMiniType>(schema: Schema) {
  return (value: unknown): value is z.infer<Schema> => schema.safeParse(value).success;
}
