// What `DisposableStack` and `AsyncDisposableStack` share: everything but how a resource is released
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";
import type { Callable } from "#es/shared/values.ts";
import { requireFunction, requireObject } from "#es/shared/values.ts";

/** Releases one resource. */
type Release = () => unknown;

/** An error on its way out, told apart from none at all: `undefined` can be thrown too. */
interface Failure {
  error: unknown;
}

/** What differs between the two. */
interface StackKind {
  name: string;
  /** How a value is released, or `undefined` for one that takes no more than its place on the stack. */
  releaseOf(value: unknown): Release | undefined;
}

/** What is thrown when releasing a resource fails: with an error on its way out already, both are kept. */
export function failureAfter({ earlier, error }: { earlier: Failure | undefined; error: unknown }) {
  return { error: earlier ? new SuppressedError(error, earlier.error) : error } satisfies Failure;
}

/** The method that a resource has under a symbol, for one call later on. */
export function methodUnder({ resource, key }: { resource: unknown; key: symbol }) {
  requireObject(resource);
  const method = resource[key] ?? undefined;
  if (method === undefined) {
    return undefined;
  }

  requireFunction(method);
  return () => apply(method, resource, []);
}

/** Refuses a resource that has no method to release it. */
export function requireRelease(release: Release | undefined) {
  if (release === undefined) {
    throw new TypeError("The object has no method that disposes of it");
  }

  return release;
}

/** A constructor of stacks, and what takes the resources out of one when it is disposed of. */
export function createStack({ name, releaseOf }: StackKind) {
  /** The resources of each stack, the first one first; none once it is disposed of. */
  const stacks = new WeakMap<object, (Release | undefined)[] | undefined>();

  function resourcesOf(stack: object) {
    const isStack = stacks.has(stack);
    if (!isStack) {
      throw new TypeError(`This is not of the kind ${name}`);
    }

    return stacks.get(stack);
  }

  function openResourcesOf(stack: object) {
    const resources = resourcesOf(stack);
    if (resources === undefined) {
      throw new ReferenceError(`The ${name} is disposed of already`);
    }

    return resources;
  }

  class Stack {
    constructor() {
      stacks.set(this, []);
    }
  }

  define({
    target: Stack.prototype,
    members: {
      get disposed() {
        return resourcesOf(this) === undefined;
      },
      use(value: unknown) {
        openResourcesOf(this).push(releaseOf(value));
        return value;
      },
      adopt(value: unknown, onDispose: Callable) {
        const resources = openResourcesOf(this);
        requireFunction(onDispose);
        resources.push(() => apply(onDispose, undefined, [value]));
        return value;
      },
      defer(onDispose: Callable) {
        const resources = openResourcesOf(this);
        requireFunction(onDispose);
        resources.push(() => apply(onDispose, undefined, []));
      },
      move() {
        const moved = new Stack();
        stacks.set(moved, openResourcesOf(this));
        stacks.set(this, undefined);
        return moved;
      }
    }
  });
  Object.defineProperty(Stack.prototype, Symbol.toStringTag, {
    value: name,
    configurable: true
  });
  return {
    stackClass: Stack,
    /** The resources of a stack that is now disposed of, the last one first; none if it was before. */
    emptied(stack: object) {
      const resources = resourcesOf(stack) ?? [];
      stacks.set(stack, undefined);
      return resources.toReversed();
    }
  };
}

/** Gives a stack the method that disposes of it, which is there under a symbol as well. */
export function defineDisposal({ prototype, members, key }: { prototype: object; members: object; key: symbol }) {
  define({
    target: prototype,
    members
  });
  const [method] = Object.values(members);
  define({
    target: prototype,
    members: {
      [key]: method
    }
  });
}
