// Generated from `tooling/contract/relay/relay.schema.json` by the relay contract test: do not edit. Run the tests
// with UPDATE_CONTRACT=1 after `cargo test -p vscode-relay` rewrote the schema

/** What the loader asks. */
export const RelayCommand = Object.freeze({
  REQUEST: "request",
  ABORT: "abort",
  DELIVERED: "delivered",
  PULL: "pull"
} as const);

/** What the relay answers. */
export const RelayEvent = Object.freeze({
  HEAD: "head",
  CHUNK: "chunk",
  END: "end",
  ERROR: "error"
} as const);

/** What becomes of the request an abort stops reading. */
export const OnAbort = Object.freeze({
  CANCEL: "cancel",
  KEEP: "keep"
} as const);

/** How the relay sends a request. */
export const ProxyRoute = Object.freeze({
  DIRECT: "direct",
  SYSTEM: "system",
  THROUGH: "through"
} as const);

/** Why a request got no whole response: the `reason` of an error event. */
export const FailureReason = Object.freeze({
  UPSTREAM: "upstream",
  TAKEN_OVER: "taken-over",
  STALLED: "stalled"
} as const);
