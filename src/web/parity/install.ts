import * as z from "zod/mini";

// How each API reaches a page's globals: one definition, undone by the function it returns
import { createGuard } from "#lib/zod-guard.ts";

/** Puts the parity layer's pieces back as they were. */
export type Uninstall = () => void;

const isBag = createGuard(z.record(z.string(), z.unknown()));

function removeKey({ target, key }: { target: object; key: string }) {
  if (isBag(target)) {
    delete target[key];
  }
}

function define({ target, key, descriptor }: { target: object; key: string; descriptor: PropertyDescriptor }) {
  const previous = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: previous?.enumerable ?? false,
    ...descriptor
  });
  return () => {
    if (previous === undefined) {
      removeKey({
        target,
        key
      });
      return;
    }

    Object.defineProperty(target, key, previous);
  };
}

/** Defines `value` on `target`, and returns what restores the previous own property, or removes it. */
export function defineOn({ target, key, value }: { target: object; key: string; value: unknown }) {
  return define({
    target,
    key,
    descriptor: {
      value,
      writable: true
    }
  });
}

/** Defines a getter on `target`, undone as `defineOn`. */
export function defineGetter({ target, key, get }: { target: object; key: string; get: () => unknown }) {
  return define({
    target,
    key,
    descriptor: {
      get
    }
  });
}

/** Joins undo functions, last in first out. */
export function combine(uninstalls: readonly Uninstall[]) {
  return () => {
    for (const uninstall of uninstalls.toReversed()) {
      uninstall();
    }
  };
}
