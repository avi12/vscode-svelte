// The shapes many modules check for
import { lazyGuard } from "./guard.ts";

/** Any object, a class instance or a module among them, whose members are still unknown. */
export const isObject = lazyGuard(z =>
  z.custom<Record<PropertyKey, unknown>>(value => typeof value === "object" && value !== null)
);

export const isFunction = lazyGuard(z =>
  z.custom<(...args: unknown[]) => unknown>(value => typeof value === "function")
);

export const isString = lazyGuard(z => z.string());

export const isThenable = lazyGuard(z =>
  z.custom<PromiseLike<unknown>>(
    value => typeof value === "object" && value !== null && "then" in value && typeof value.then === "function"
  )
);

export const isDisposable = lazyGuard(z =>
  z.custom<{ dispose(): unknown }>(
    value => typeof value === "object" && value !== null && "dispose" in value && typeof value.dispose === "function"
  )
);
