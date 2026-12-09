// Window focus for `document.hasFocus` and the `focus` and `blur` events, from `window.state`
import { isWindowState } from "#web/parity/guards.ts";
import { combine, defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

/** The scope `installWindowState` works on. */
export interface FocusScope {
  dispatchEvent(event: Event): boolean;
  document: object;
}

/**
 * `document.hasFocus()` answers whether VS Code's window is focused, and the window gets `focus` and `blur` as it
 * changes. Differences from the web: window level (the webview's own focus is not what is reported), and the events
 * do not bubble from an element.
 */
export async function installWindowState({ scope, port }: { scope: FocusScope; port: ParityPort }) {
  const first = await port.call(ParityMember.WINDOW_STATE, []);
  if (!isWindowState(first)) {
    throw new TypeError("The host answered the window state with something else");
  }

  let focused = first.focused;
  const stop = port.subscribe(ParityMember.WINDOW_STATE_CHANGED, state => {
    const isChange = isWindowState(state) && state.focused !== focused;
    if (!isChange) {
      return;
    }

    focused = state.focused;
    scope.dispatchEvent(new Event(focused ? "focus" : "blur"));
  });

  return combine([
    stop,
    defineOn({
      target: scope.document,
      key: "hasFocus",
      value: () => focused
    })
  ]);
}
