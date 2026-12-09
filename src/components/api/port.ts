// The one seam between the stores and the page client: the stores only ever talk to an `ApiPort`

/** Stops a subscription; calling it twice is harmless. */
export type Unsubscribe = () => void;

/** One call of a member. */
export interface PortCall {
  args?: readonly unknown[];
  member: string;
}

/** One subscription to an event member. */
export interface PortSubscription {
  event: string;
  listener: (payload: unknown) => void;
}

/**
 * What the typed page client (`src/webview/api`) satisfies. `member` is a path of the generated tables
 * (`window.activeTextEditor`); a `value` member is read with no arguments.
 */
export interface ApiPort {
  /** Calls a function member, or reads a value member (no `args`), and answers with the serializable result. */
  call(request: PortCall): Promise<unknown>;
  /** Listens to an event member; the listener gets each serializable payload until the returned function runs. */
  subscribe(request: PortSubscription): Unsubscribe;
}

/** The page client's port: a member by path, and an event by path. */
export interface PathPort {
  call(member: string, args?: readonly unknown[]): Promise<unknown>;
  subscribe(member: string, listener: (value: unknown) => void): Unsubscribe;
}

/** An `ApiPort` over a path port, which is what `createPort` of `vscode-svelte/vscode` makes. */
export function toApiPort(port: PathPort) {
  const apiPort: ApiPort = {
    call: ({ member, args }) => port.call(member, args),
    subscribe: ({ event, listener }) => port.subscribe(event, listener)
  };
  return apiPort;
}

let current: ApiPort | undefined;

/** Installs the port the stores use; a page does it once at start, and again for a reconnected client. */
export function setApiPort(port: ApiPort | undefined) {
  current = port;
}

/** The installed port, or undefined before a page installs one (server render, tests). */
export function getApiPort() {
  return current;
}
