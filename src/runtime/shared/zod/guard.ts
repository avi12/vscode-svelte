// The one home of the runtime's type guards. A value that crosses a boundary (a message, parsed JSON, a file, a
// `globalThis` store, what `require` answers) is checked by a schema here or beside its protocol, and its type is
// inferred from that schema
import type * as z from "zod";
import type * as mini from "zod/mini";
import type { ZodMiniType } from "zod/mini";

import { zod } from "./instance.ts";

/**
 * A type guard from a schema, for a value that is used as it is rather than as a parsed copy; takes `zod/mini`
 * schemas too, so code bundled into a webview page stays small
 */
export function createGuard<Schema extends z.ZodType | ZodMiniType>(schema: Schema) {
  return (value: unknown): value is z.infer<Schema> => schema.safeParse(value).success;
}

/**
 * A guard of a declared type that checks every member the type names, which a member added to the type must join. The
 * value is used as it is. Only the named members are read, so an object of VS Code is checked with `z.object`:
 * `z.looseObject` reads every member, and a getter of a proposed API throws.
 */
export function lazyShape<Typed>(build: (z: typeof mini) => { [Key in keyof Required<Typed>]: ZodMiniType }) {
  return lazyGuard(z => {
    const shape = z.object(build(z));
    return z.custom<Typed>(value => shape.safeParse(value).success);
  });
}

/**
 * A guard whose schema is built at its first use, since the runtime gets zod only once a session starts:
 * `const isEntry = lazyGuard(z => z.object({ name: z.string() }));`
 */
export function lazyGuard<Schema extends ZodMiniType>(build: (z: typeof mini) => Schema) {
  let built: Schema | undefined;
  return (value: unknown): value is mini.infer<Schema> => {
    built ??= build(zod());
    return built.safeParse(value).success;
  };
}
