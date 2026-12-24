// `AsyncDisposableStack` (ES2027)
import { defineConstructor } from "#es/shared/define.ts";

import { createStack, defineDisposal, failureAfter, methodUnder, requireRelease } from "./stack.ts";
import { install as installSuppressedError } from "./suppressed-error.ts";
import { install as installSymbols } from "./symbols.ts";

const NAME = "AsyncDisposableStack";

/** How a resource is released: by its asynchronous method, or by the other one, whose result nobody waits for. */
function releaseOf(resource: unknown) {
  if (resource === undefined || resource === null) {
    return undefined;
  }

  const release = methodUnder({
    resource,
    key: Symbol.asyncDispose
  });
  if (release) {
    return release;
  }

  const releaseNow = requireRelease(
    methodUnder({
      resource,
      key: Symbol.dispose
    })
  );
  return async () => {
    releaseNow();
  };
}

function createAsyncDisposableStack() {
  const { stackClass, emptied } = createStack({
    name: NAME,
    releaseOf
  });
  defineDisposal({
    prototype: stackClass.prototype,
    key: Symbol.asyncDispose,
    members: {
      async disposeAsync() {
        const releases = emptied(this);
        let failure: ReturnType<typeof failureAfter> | undefined;
        let hasWaited = false;
        for (const release of releases.filter(found => found !== undefined)) {
          try {
            const released = release();
            hasWaited = true;
            await released;
          } catch (error) {
            failure = failureAfter({
              earlier: failure,
              error
            });
          }
        }

        const isWaitDue = !hasWaited && releases.includes(undefined);
        if (isWaitDue) {
          await undefined;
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
    create: createAsyncDisposableStack
  });
}
