import type * as z from "zod";

/** Checks `input` against `schema`; throws a `TypeError` naming every issue, as the platform does. */
export function parseOrThrow<Output>({ schema, input }: { schema: z.ZodType<Output>; input: unknown }) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map(({ path, message }) => `${path.join(".") || "argument"}: ${message}`);
    throw new TypeError(`Invalid arguments. ${issues.join("; ")}`);
  }

  return result.data;
}
