// The runtime checks the api shares: a value is tested by a schema, never by `typeof`
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";

/** Whether a value is a function that takes anything. */
export const isCallable = createGuard(
  z.custom<(...args: unknown[]) => unknown>(value => z.function().safeParse(value).success)
);

/** Whether a value is an object with string keys, a class instance included. */
export const isObject = createGuard(z.looseObject({}));

/** Whether a value is a plain object: not an array, and not an instance of a class. */
export const isPlain = createGuard(z.record(z.string(), z.unknown()));
