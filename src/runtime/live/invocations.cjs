// @ts-check
// Every call into the extension's code (a command, listener, provider or task, and an explicit operation such as
// `withProgress`) runs as an invocation: one light record in an AsyncLocalStorage store. Handles made while it is
// pending are tied to it by `handles.own`, so a swap spares them; `settle` hands them back (kept when the generation
// is current, ended when it was swapped out). Nothing is allocated beyond the record, and a call that returns
// synchronously settles before it returns, so a fast call leaves nothing behind.
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");

/** Where the one store lives, shared by every copy of this module. */
const INVOCATIONS = Symbol.for("vscode-svelte.invocations");

/**
 * The member of the `vscode` an extension's code imports that holds its session's operations. Each extension of the
 * host has its own, so a global would hand one extension's work to another's. Must match `OPERATIONS_MEMBER` of
 * `shared/native/operations/types.ts`.
 */
const OPERATIONS_MEMBER = "vscodeSvelteOperations";

/**
 * @typedef {object} Invocation
 * @property {string} label  What was called, for logs
 * @property {string | undefined} scope  The entrypoint whose code it is
 * @property {boolean} isOperation  Opened explicitly (`withProgress`, `runDetached`), so its children end with it
 * @property {boolean} isActivation  An `activate`: what it opens is its generation's, as the next one opens its own
 * @property {boolean} settled  Whether the call is over
 * @property {number} startedAt  When it began, in milliseconds
 * @property {Set<() => void>} [settling]  Run once when it settles; made on first use
 */

/** @returns {AsyncLocalStorage<Invocation>} */
function storage() {
  const shared = Object(globalThis);
  shared[INVOCATIONS] ??= new AsyncLocalStorage();
  return shared[INVOCATIONS];
}

/** The invocation the running code belongs to, if any. @returns {Invocation | undefined} */
function currentInvocation() {
  return storage().getStore();
}

/** Whether a call into the extension is pending now, which what it opens belongs to; an activation is not one. */
function isInCall() {
  const invocation = currentInvocation();
  return invocation !== undefined && !invocation.settled && !invocation.isActivation;
}

/** @param {Invocation} invocation */
function settle(invocation) {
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

/** Runs `callback` when the invocation settles; at once when it already has. @param {{ invocation: Invocation, callback: () => void }} parts */
function whenSettled({ invocation, callback }) {
  if (invocation.settled) {
    callback();
    return;
  }

  (invocation.settling ??= new Set()).add(callback);
}

/**
 * Runs `task` as an invocation of `scope`'s code.
 * @template T
 * @param {{ label: string, scope: string | undefined, task: () => T, isOperation?: boolean, isActivation?: boolean }} parts
 * @returns {T}
 */
function invoke({ label, scope, task, isOperation = false, isActivation = false }) {
  /** @type {Invocation} */
  const invocation = {
    label,
    scope,
    isOperation,
    isActivation,
    settled: false,
    startedAt: Date.now()
  };
  /** @type {T} */
  let result;
  try {
    result = storage().run(invocation, task);
  } catch (error) {
    settle(invocation);
    throw error;
  }

  const then = /** @type {{ then?: unknown } | null | undefined} */ (result)?.then;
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
 * @param {() => boolean} isRetired Whether the generation of the caller was swapped out
 * @returns {() => boolean}
 */
function retiredUnlessPending(isRetired) {
  const invocation = currentInvocation();
  return () => isRetired() && (invocation === undefined || invocation.settled);
}

/** The owner an invocation's handles are tied to; made on the first handle, with its hand-back when it settles. */
const owners = new WeakMap();
/** @type {Set<(owner: Owner) => void>} */
const handBacks = new Set();

/**
 * @typedef {object} Owner  A `handles` owner (`OwningModule`) of an operation lifetime whose handles outlast a swap
 * @property {string} key  Unique to the invocation
 * @property {string} file  Names it in logs
 * @property {"operation"} lifetime  Outlasts a swap
 * @property {boolean} isEnded  Never set by this
 */

/**
 * Says what happens to the handles an invocation held once it settles: `handles` keeps the ones of a current
 * generation as its own and ends the ones of a swapped-out generation.
 * @param {(owner: Owner) => void} callback
 * @returns {() => unknown} What stops it
 */
function onHandBack(callback) {
  handBacks.add(callback);
  return () => handBacks.delete(callback);
}

let counter = 0;

/**
 * What `handles.own` ties a handle made now to, or nothing outside an invocation.
 * @returns {Owner | undefined}
 */
function currentOwner() {
  const invocation = currentInvocation();
  if (!invocation || invocation.settled) {
    return undefined;
  }

  let owner = owners.get(invocation);
  if (!owner) {
    counter += 1;
    const made = {
      key: `invocation:${counter}`,
      file: `invocation:${invocation.label}`,
      lifetime: /** @type {const} */ ("operation"),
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

module.exports = {
  OPERATIONS_MEMBER,
  currentOwner,
  onHandBack,
  retiredUnlessPending,
  currentInvocation,
  isInCall,
  invoke,
  settle,
  whenSettled
};
