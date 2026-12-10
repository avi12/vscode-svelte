// Gives a host module its own `fetch`, as a constant of the module. `globalThis.fetch` answers with it only to the
// extension's code (`../tracked/process-handles.cjs`), as the extension host is shared with other extensions

import { processWide } from "#runtime/shared/process-wide.ts";

import { usesBareName } from "./bare-names.ts";

/** The global by which each graph's modules reach their `fetch`. */
const FETCH_REGISTRY = "vscodeHotFetches";
/** The `fetch` of each graph in this process, by token. */
export function fetches() {
  return processWide({
    key: FETCH_REGISTRY,
    is: isFetches,
    create: () => new Map<string, typeof fetch>()
  });
}

function isFetches(value: unknown): value is Map<string, typeof fetch> {
  return value instanceof Map && [...value.values()].every(kept => typeof kept === "function");
}

/** What goes before a module's code, on its first line; nothing for one that does not use `fetch`. */
export function fetchPreamble({ code, token }: { code: string; token: string }) {
  const isWanted = usesBareName({
    code,
    name: "fetch"
  });
  return isWanted ? `const fetch=globalThis.${FETCH_REGISTRY}.get(${JSON.stringify(token)});` : "";
}
