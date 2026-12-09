// The page's own link to the host, as the port the stores read
import { createPort } from "#webview/api/page/port.ts";
import type { ApiScope } from "#webview/api/page/scope.ts";

import { setApiPort, toApiPort } from "./port.ts";

/**
 * Installs the page client as the stores' port; call it once from the page's entry (`entrypoints/panel/main.ts`).
 * Returns what removes it.
 */
export function connectApiPort(scope?: ApiScope) {
  setApiPort(toApiPort(createPort(scope)));
  return () => setApiPort(undefined);
}
