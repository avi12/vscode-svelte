import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";

/** A function of any shape, such as an event or an API call */
export const isFunction = createGuard(
  z.custom<(...args: unknown[]) => unknown>(value => z.function().safeParse(value).success)
);
/** An object whose properties can be read by any key (a namespace, a service, an instance) */
export const isObject = createGuard(z.looseObject({}));
/** A property name rather than a symbol */
export const isName = createGuard(z.string());
