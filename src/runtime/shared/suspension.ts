// The one place a real stop of the extension is announced: `deactivate` raises it, each generation of the web APIs
// answers it. A global, since the built extension and the web APIs are bundled apart

const HANDLERS = Symbol.for("vscode-svelte.suspension");
/** VS Code gives `deactivate` about 5 s; the listeners get most of a third of it, as in intellij-svelte. */
export const SUSPEND_BUDGET_MS = 1500;

type Handler = () => Promise<void>;
type WithHandlers = typeof globalThis & { [HANDLERS]?: Set<Handler> };

function handlers() {
  const holder: WithHandlers = globalThis;
  holder[HANDLERS] ??= new Set();
  return holder[HANDLERS];
}

/**
 * Has `handler` run when the extension stops for real, not when a dev hot swap replaces a generation.
 *
 * @returns What takes the handler away again
 * @example
 *   const forget = onRealStop(async () => await flush());
 */
export function onRealStop(handler: Handler) {
  handlers().add(handler);
  return () => {
    handlers().delete(handler);
  };
}

/**
 * Runs every handler, waiting for the promises they return up to the budget, once per call.
 *
 * @example
 *   await announceRealStop();
 */
export async function announceRealStop() {
  const running = Promise.allSettled(Array.from(handlers(), handler => handler()));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const capped = new Promise<void>(resolve => {
    timer = setTimeout(resolve, SUSPEND_BUDGET_MS);
  });
  await Promise.race([running, capped]);
  clearTimeout(timer);
}
