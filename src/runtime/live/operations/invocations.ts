// Every call into the extension's code (a command, listener, provider or task, and an explicit operation such as
// `withProgress`) runs as an invocation: one light record in an AsyncLocalStorage store. Handles made while it is
// pending are tied to it by `handles.own`, so a swap spares them; `settle` hands them back (kept when the generation
// is current, ended when it was swapped out). Nothing is allocated beyond the record, and a call that returns
// synchronously settles before it returns, so a fast call leaves nothing behind.

import { AsyncLocalStorage } from "node:async_hooks";

/** Where the one store lives, shared by every copy of this module. */
const INVOCATIONS: unique symbol = Symbol.for("vscode-svelte.invocations");

/**
 * The member of the `vscode` an extension's code imports that holds its session's operations. Each extension of the
 * host has its own, so a global would hand one extension's work to another's. Must match `OPERATIONS_MEMBER` of
 * `shared/native/operations/types.ts`.
 */
export const OPERATIONS_MEMBER = "vscodeSvelteOperations";

interface Invocation {
  /** What was called, for logs */
  label: string;
  /** The entrypoint whose code it is */
  scope: string | undefined;
  /** Opened explicitly (`withProgress`, `runDetached`), so its children end with it */
  isOperation: boolean;
  /** An `activate`: what it opens is its generation's, as the next one opens its own */
  isActivation: boolean;
  /** Whether the call is over */
  settled: boolean;
  /** When it began, in milliseconds */
  startedAt: number;
  /** Run once when it settles; made on first use */
  settling?: Set<() => void>;
}

function storage() {
  const shared: typeof globalThis & { [INVOCATIONS]?: AsyncLocalStorage<Invocation> } = globalThis;
  return (shared[INVOCATIONS] ??= new AsyncLocalStorage<Invocation>());
}

/** The invocation the running code belongs to, if any. */
export function currentInvocation() {
  return storage().getStore();
}

/** Whether a call into the extension is pending now, which what it opens belongs to; an activation is not one. */
export function isInCall() {
  const invocation = currentInvocation();
  return invocation !== undefined && !invocation.settled && !invocation.isActivation;
}

/** Ends the invocation, and runs what waited for that. */
export function settle(invocation: Invocation) {
  if (invocation.settled) {
    return;
  }

  invocation.settled = true;
  for (const callback of invocation.settling ?? []) {
    try {
      callback();
    } catch {
      // A handle that failed to end must not stop the rest
    }
  }
}

/** Runs `callback` when the invocation settles; at once when it already has. */
export function whenSettled({ invocation, callback }: { invocation: Invocation; callback: () => void }) {
  if (invocation.settled) {
    callback();
    return;
  }

  (invocation.settling ??= new Set()).add(callback);
}

/** Runs `task` as an invocation of `scope`'s code. */
export function invoke<T>({
  label,
  scope,
  task,
  isOperation = false,
  isActivation = false
}: {
  label: string;
  scope: string | undefined;
  task: () => T;
  isOperation?: boolean;
  isActivation?: boolean;
}) {
  const invocation: Invocation = {
    label,
    scope,
    isOperation,
    isActivation,
    settled: false,
    startedAt: Date.now()
  };

  let result: T;
  try {
    result = storage().run(invocation, task);
  } catch (error) {
    settle(invocation);
    throw error;
  }

  const value: unknown = result;
  const isHolder = (typeof value === "object" && value !== null) || typeof value === "function";
  const then = isHolder && "then" in value ? value.then : undefined;
  if (typeof then !== "function") {
    settle(invocation);
    return result;
  }

  function done() {
    settle(invocation);
  }
  then.call(result, done, done);
  return result;
}

/**
 * What a request asks to know whether its caller was swapped out: a caller whose call is still pending is the live
 * one, so a body it reads is delivered; only the one that settled and was swapped out lets go. Taken at the call.
 * @param isRetired - Whether the generation of the caller was swapped out
 */
export function retiredUnlessPending(isRetired: () => boolean) {
  const invocation = currentInvocation();
  return () => isRetired() && (invocation === undefined || invocation.settled);
}

/** The owner an invocation's handles are tied to; made on the first handle, with its hand-back when it settles. */
const owners = new WeakMap<Invocation, Owner>();

const handBacks = new Set<(owner: Owner) => void>();

/** A `handles` owner (`OwningModule`) of an operation lifetime whose handles outlast a swap */
interface Owner {
  /** Unique to the invocation */
  key: string;
  /** Names it in logs */
  file: string;
  /** Outlasts a swap */
  lifetime: "operation";
  /** Never set by this */
  isEnded: boolean;
}

/**
 * Says what happens to the handles an invocation held once it settles: `handles` keeps the ones of a current
 * generation as its own and ends the ones of a swapped-out generation.
 * @returns What stops it
 */
export function onHandBack(callback: (owner: Owner) => void) {
  handBacks.add(callback);
  return () => handBacks.delete(callback);
}

let counter = 0;

/** What `handles.own` ties a handle made now to, or nothing outside an invocation. */
export function currentOwner() {
  const invocation = currentInvocation();
  if (!invocation || invocation.settled) {
    return undefined;
  }

  let owner = owners.get(invocation);
  if (!owner) {
    counter += 1;
    const made: Owner = {
      key: `invocation:${counter}`,
      file: `invocation:${invocation.label}`,
      lifetime: "operation",
      isEnded: false
    };
    owner = made;
    owners.set(invocation, made);
    whenSettled({
      invocation,
      callback() {
        for (const handBack of handBacks) {
          handBack(made);
        }
      }
    });
  }

  return owner;
}
