// `confirm`, asynchronously: VS Code's modal with one confirming item
import { isString } from "#web/parity/guards.ts";
import { defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

const CONFIRM_ITEM = "OK";

/**
 * As `confirm`, but a promise, as a webview blocks the sync one: `true` when the user chose OK, `false` on Cancel or
 * on closing the dialog.
 */
export function createConfirmAsync(port: ParityPort) {
  return async function confirmAsync(message = "") {
    const chosen = await port.call(ParityMember.SHOW_WARNING_MESSAGE, [String(message), { modal: true }, CONFIRM_ITEM]);
    return isString(chosen) && chosen === CONFIRM_ITEM;
  };
}

/** Installs `confirmAsync` on `scope`; the native `confirm` stays as it is. */
export function installConfirmAsync({ scope, port }: { scope: object; port: ParityPort }) {
  return defineOn({
    target: scope,
    key: "confirmAsync",
    value: createConfirmAsync(port)
  });
}
