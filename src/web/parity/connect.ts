// The parity layer over the page client's port: what a page calls once from its entry
import { createPort } from "#webview/api/page/port.ts";

import { installParity } from "./parity.ts";
import type { ParityApi, ParityOptions, ParityScope } from "./parity.ts";

/**
 * Installs the web APIs asked for on the page, answered by the host within its `allow`; returns what removes them.
 * @example
 * // entrypoints/panel/main.ts
 * const uninstall = await connectParity({ apis: [ParityApi.CLIPBOARD, ParityApi.OPEN] });
 */
export function connectParity({
  apis,
  options,
  scope = globalThis
}: {
  apis: readonly ParityApi[];
  options?: ParityOptions | undefined;
  scope?: ParityScope;
}) {
  return installParity({
    scope,
    port: createPort(),
    apis,
    ...(options && {
      options
    })
  });
}
