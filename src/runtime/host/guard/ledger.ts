// What outlives every version of the runtime, kept on the global object by extension folder: what ends the running
// core, and every registration made with VS Code that is not disposed yet. A core that a broken runtime lost is ended
// from here by the next one that starts anew, so nothing it registered stays in the way

import type { RestartRequest } from "#runtime/host/changes/plan.ts";

const LEDGERS = Symbol.for("vscode-svelte.runtime");
/** What the namespaces register with VS Code. */
const REGISTERS = /^(?:register|create)[A-Z]/;
/** What the person sees and works in, which no cleanup closes. */
const KEPT_OPEN = new Set(["createTerminal", "createWebviewPanel"]);

/**
 *
 */
export interface Ledger {
  /** What VS Code holds and is not disposed yet */
  registrations: Set<{ dispose(): unknown }>;
  /** The recording `vscode` of each real one, which keeps its identity */
  recorded: WeakMap<object, any>;
  /** Ends the core that runs now */
  end: (() => Promise<void>) | undefined;
  /** The entrypoints that ran when the runtime was last handed over */
  expected: string[];
  /** The runtime modules changed since the last takeover that held */
  pending: Set<string>;
  /**
   * Whether one of those changes needs the host modules started anew; kept beside
   * `restart` for a session of the runtime from before it
   */
  isRestartPending: boolean;
  /** The same, with its reason */
  restart?: RestartRequest | undefined;
  /** The signal obeyed last */
  seenSignal: string | undefined;
  /** What the next session that runs is to say */
  notice: string | undefined;
}

/**
 *
 */
export function ledgerOf(root: string) {
  const holder = globalThis as { [LEDGERS]?: Map<string, Ledger> };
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

function note({ registrations, result }: { registrations: Ledger["registrations"]; result: any }) {
  if (typeof result?.dispose !== "function") {
    return result;
  }

  const dispose = result.dispose;
  try {
    result.dispose = function (...args: unknown[]) {
      registrations.delete(result);
      return dispose.apply(this, args);
    };
  } catch {
    // A frozen one stays listed, and disposing it again does nothing
  }

  registrations.add(result);
  return result;
}

/** A copy of a namespace whose registrations are noted; VS Code freezes its namespaces, so a copy. */
function recordNamespace({ namespace, registrations }: { namespace: any; registrations: Ledger["registrations"] }) {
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
      value: (...args: unknown[]) =>
        note({
          registrations,
          result: register.apply(namespace, args)
        })
    };
  }
  return Object.defineProperties({}, descriptors);
}

/** `vscode` with every registration noted in the ledger. */
export function recording<V extends object>({ ledger, vscode }: { ledger: Ledger; vscode: V }) {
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

/** Before a core is made anew: ends the one still there, then disposes what it left registered. */
export async function sweep({ ledger, log }: { ledger: Ledger; log: (error: unknown) => void }) {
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
