// `DisposableStack` (ES2027)
import { defineConstructor } from "#es/shared/define.ts";

import { createStack, defineDisposal, failureAfter, methodUnder, requireRelease } from "./stack.ts";
import { install as installSuppressedError } from "./suppressed-error.ts";
import { install as installSymbols } from "./symbols.ts";

const NAME = "DisposableStack";

function createDisposableStack() {
  const { stackClass, emptied } = createStack({
    name: NAME,
    releaseOf: resource =>
      resource === undefined || resource === null
        ? undefined
        : requireRelease(
            methodUnder({
              resource,
              key: Symbol.dispose
            })
          )
  });
  defineDisposal({
    prototype: stackClass.prototype,
    key: Symbol.dispose,
    members: {
      dispose() {
        let failure: ReturnType<typeof failureAfter> | undefined;
        for (const release of emptied(this)) {
          try {
            release?.();
          } catch (error) {
            failure = failureAfter({
              earlier: failure,
              error
            });
          }
        }

        if (failure) {
          throw failure.error;
        }
      }
    }
  });
  return stackClass;
}

/** Adds it where the engine lacks it, with the symbols and the error that it needs. */
export function install() {
  installSymbols();
  installSuppressedError();
  defineConstructor({
    name: NAME,
    create: createDisposableStack
  });
}
