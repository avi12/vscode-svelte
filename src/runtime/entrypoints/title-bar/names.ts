// The names a title bar action is known by on both sides: the manifest that `build` writes and the commands and
// context key the runtime registers. Pure, so each side reads the same answer
import type { TitleBarActionData } from "./model.ts";

/**
 * The context key that holds an action's current state, read by the `when` of each state's menu entries.
 *
 * @example
 * stateContextKey("lab.wrap"); // "lab.wrap.state"
 * vscode.commands.executeCommand("setContext", stateContextKey("lab.wrap"), "on");
 */
export function stateContextKey(command: string) {
  return `${command}.state`;
}

/**
 * The command a title bar button of one state runs; each state is its own command, since a menu takes its icon from
 * the command.
 *
 * @example
 * stateCommand({ command: "lab.wrap", stateId: "on" }); // "lab.wrap.on"
 */
export function stateCommand({ command, stateId }: { command: string; stateId: string }) {
  return `${command}.${stateId}`;
}

/**
 * The state an action starts in: `initialState` when it names one of the states, else the first.
 *
 * @example
 * initialStateOf({ states: [{ id: "off", title: "Off" }], initialState: undefined }); // "off"
 */
export function initialStateOf({ states, initialState }: Pick<TitleBarActionData, "states" | "initialState">) {
  const named = states.find(state => state.id === initialState);
  return (named ?? states[0])?.id ?? "";
}

/**
 * The `when` under which one state's button shows. The initial state also shows before the extension has set the key,
 * so a button is there from the window's start; a single state needs no condition.
 *
 * @example
 * stateWhen({ action, stateId: "on" }); // "lab.wrap.state == on"
 * stateWhen({ action, stateId: "off" }); // "lab.wrap.state != on" when "off" is the initial state
 */
export function stateWhen({
  action: { command, states, initialState },
  stateId
}: {
  action: Pick<TitleBarActionData, "command" | "states" | "initialState">;
  stateId: string;
}) {
  if (states.length < 2) {
    return undefined;
  }

  const key = stateContextKey(command);
  if (
    stateId !==
    initialStateOf({
      states,
      initialState
    })
  ) {
    return `${key} == ${stateId}`;
  }

  return states
    .filter(state => state.id !== stateId)
    .map(state => `${key} != ${state.id}`)
    .join(" && ");
}

/**
 * Both conditions, each kept whole: the user's own `when` may hold an `||`.
 *
 * @example
 * bothWhen({ first: "a", second: "b || c" }); // "a && (b || c)"
 */
export function bothWhen({ first, second }: { first?: string | undefined; second?: string | undefined }) {
  const parts = [first, second].filter(part => part !== undefined && part !== "");
  if (parts.length < 2) {
    return parts[0];
  }

  return parts.map(part => (part?.includes("||") ? `(${part})` : part)).join(" && ");
}
