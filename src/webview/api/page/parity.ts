// The seam for the web-API and `chrome.*` parity layers (units E and E2): each member the decision table gives to the
// web or to `chrome` registers one binding, which installs the page-side polyfill on top of the page's port
import { API_TABLES, Decision, TOP_LEVEL } from "#shared/api/api.ts";
import type { Decision as DecisionName } from "#shared/api/api.ts";
import type { PageDisposable } from "#webview/api/types.ts";

import type { PagePort } from "./port.ts";
import type { ApiScope } from "./scope.ts";

/** What a layer gets to install itself with. */
export interface ParityContext {
  /** Calls and listens by member path, scoped bridge or generic api alike. */
  port: PagePort;
  /** The component or page lifetime the polyfill's handles and listeners end with. */
  scope: ApiScope;
  /** Where the polyfill installs the web API or `chrome`: `globalThis`, or a stand-in in a test. */
  target: object;
}

/** One member the decision table gives to a web API or to `chrome.*`. */
export interface ParityBinding {
  /** The decision table's parity id (`web-1`, `chrome-6`): the key `decisions.json` and the generated tables share. */
  parity: string;
  /** The `vscode` member the polyfill is served by, as a path (`env.clipboard`). */
  member: string;
  /** Installs the polyfill on `context.target`; the returned handle removes it. */
  install(context: ParityContext): PageDisposable;
}

/** What a registry says of a binding it refuses. */
const REFUSAL = {
  UNKNOWN_MEMBER: "is not a member of the VS Code API",
  NOT_PARITY: "is not given to a web API or chrome by the decision table",
  WRONG_PARITY: "has another parity id in the decision table"
} as const;

/** The table's member for a path, by namespace and name; the top level (classes, types) has no calls. */
function tableMember(path: string) {
  const [namespace = "", name = ""] = path.split(".");
  return API_TABLES.find(table => table.namespace === namespace && namespace !== TOP_LEVEL)?.members.find(
    member => member.name === name
  );
}

/** Checks a binding against the generated tables; `undefined` when it is right. */
function refusalOf({ parity, member }: ParityBinding) {
  const found = tableMember(member);
  if (found === undefined) {
    return `${member} ${REFUSAL.UNKNOWN_MEMBER}`;
  }

  const layers: readonly DecisionName[] = [Decision.WEB, Decision.CHROME];
  if (!layers.includes(found.decision)) {
    return `${member} ${REFUSAL.NOT_PARITY}`;
  }

  return found.parity === parity ? undefined : `${member} ${REFUSAL.WRONG_PARITY}`;
}

/** The bindings of one page. */
export function createParityRegistry() {
  const bindings = new Map<string, ParityBinding>();
  return {
    /** Adds a binding, refusing one the tables do not give to a layer; returns what removes it. */
    register(binding: ParityBinding) {
      const refusal = refusalOf(binding);
      if (refusal !== undefined) {
        throw new Error(`Cannot bind ${binding.parity}: ${refusal}`);
      }

      if (bindings.has(binding.parity)) {
        throw new Error(`${binding.parity} is bound already`);
      }

      bindings.set(binding.parity, binding);
      return () => bindings.delete(binding.parity);
    },
    get: (parity: string) => bindings.get(parity),
    list: () => [...bindings.values()],
    /** Installs every binding; the returned handle removes them all. */
    installAll(context: ParityContext) {
      const installed = [...bindings.values()].map(binding => binding.install(context));

      function dispose() {
        for (const handle of installed.splice(0)) {
          handle.dispose();
        }
      }

      return {
        dispose,
        [Symbol.dispose]: dispose
      };
    }
  };
}

/** A page's registry. */
export type ParityRegistry = ReturnType<typeof createParityRegistry>;
