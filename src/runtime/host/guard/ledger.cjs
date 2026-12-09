// @ts-check
// What outlives every version of the runtime, kept on the global object by extension folder: what ends the running
// core, and every registration made with VS Code that is not disposed yet. A core that a broken runtime lost is ended
// from here by the next one that starts anew, so nothing it registered stays in the way
"use strict";

const LEDGERS = Symbol.for("vscode-svelte.runtime");
/** What the namespaces register with VS Code. */
const REGISTERS = /^(?:register|create)[A-Z]/;
/** What the person sees and works in, which no cleanup closes. */
const KEPT_OPEN = new Set(["createTerminal", "createWebviewPanel"]);

/**
 * @typedef {object} Ledger
 * @property {Set<{ dispose(): unknown }>} registrations  What VS Code holds and is not disposed yet
 * @property {WeakMap<object, any>} recorded  The recording `vscode` of each real one, which keeps its identity
 * @property {(() => Promise<void>) | undefined} end  Ends the core that runs now
 * @property {string[]} expected  The entrypoints that ran when the runtime was last handed over
 * @property {Set<string>} pending  The runtime modules changed since the last takeover that held
 * @property {boolean} isRestartPending  Whether one of those changes needs the host modules started anew; kept beside
 *   `restart` for a session of the runtime from before it
 * @property {import("../changes/plan.cjs").RestartRequest | undefined} [restart]  The same, with its reason
 * @property {string | undefined} seenSignal  The signal obeyed last
 * @property {string | undefined} notice  What the next session that runs is to say
 */

/** @param {string} root @returns {Ledger} */
function ledgerOf(root) {
  const holder = /** @type {{ [LEDGERS]?: Map<string, Ledger> }} */ (globalThis);
  const ledgers = (holder[LEDGERS] ??= new Map());
  let ledger = ledgers.get(root);
  if (!ledger) {
    ledger = {
      registrations: new Set(),
      recorded: new WeakMap(),
      end: undefined,
      expected: [],
      pending: new Set(),
      isRestartPending: false,
      seenSignal: undefined,
      notice: undefined
    };
    ledgers.set(root, ledger);
  }

  return ledger;
}

/** @param {{ registrations: Ledger["registrations"], result: any }} parts */
function note({ registrations, result }) {
  if (typeof result?.dispose !== "function") {
    return result;
  }

  const dispose = result.dispose;
  try {
    result.dispose = function (/** @type {unknown[]} */ ...args) {
      registrations.delete(result);
      return dispose.apply(this, args);
    };
  } catch {
    // A frozen one stays listed, and disposing it again does nothing
  }

  registrations.add(result);
  return result;
}

/**
 * A copy of a namespace whose registrations are noted; VS Code freezes its namespaces, so a copy.
 * @param {{ namespace: any, registrations: Ledger["registrations"] }} parts
 */
function recordNamespace({ namespace, registrations }) {
  if (typeof namespace !== "object" || namespace === null) {
    return namespace;
  }

  const descriptors = Object.getOwnPropertyDescriptors(namespace);
  const names = Object.keys(descriptors).filter(
    name => REGISTERS.test(name) && !KEPT_OPEN.has(name) && typeof descriptors[name]?.value === "function"
  );
  if (names.length === 0) {
    return namespace;
  }

  for (const name of names) {
    const register = descriptors[name]?.value;
    descriptors[name] = {
      configurable: true,
      enumerable: true,
      writable: true,
      value: (/** @type {unknown[]} */ ...args) =>
        note({
          registrations,
          result: register.apply(namespace, args)
        })
    };
  }
  return Object.defineProperties({}, descriptors);
}

/**
 * `vscode` with every registration noted in the ledger.
 * @template {object} V
 * @param {{ ledger: Ledger, vscode: V }} parts
 * @returns {V}
 */
function recording({ ledger, vscode }) {
  let recorded = ledger.recorded.get(vscode);
  if (!recorded) {
    const descriptors = Object.getOwnPropertyDescriptors(vscode);
    for (const descriptor of Object.values(descriptors)) {
      if ("value" in descriptor) {
        descriptor.value = recordNamespace({
          namespace: descriptor.value,
          registrations: ledger.registrations
        });
      }
    }
    recorded = Object.defineProperties({}, descriptors);
    ledger.recorded.set(vscode, recorded);
  }

  return recorded;
}

/**
 * Before a core is made anew: ends the one still there, then disposes what it left registered.
 * @param {{ ledger: Ledger, log: (error: unknown) => void }} parts
 */
async function sweep({ ledger, log }) {
  const { end } = ledger;
  ledger.end = undefined;
  try {
    await end?.();
  } catch (error) {
    log(error);
  }

  for (const registration of [...ledger.registrations].reverse()) {
    try {
      registration.dispose();
    } catch (error) {
      log(error);
    }
  }
  ledger.registrations.clear();
}

module.exports = {
  ledgerOf,
  recording,
  sweep
};
