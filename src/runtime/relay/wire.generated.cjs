// @ts-check
// Generated from `tooling/contract/relay/relay.schema.json` by the relay contract test: do not edit. Run the tests
// with UPDATE_CONTRACT=1 after `cargo test -p vscode-relay` rewrote the schema
"use strict";

/** What the loader asks. */
const RelayCommand = Object.freeze(
  /** @type {const} */ ({
    REQUEST: "request",
    ABORT: "abort",
    DELIVERED: "delivered",
    PULL: "pull"
  })
);

/** What the relay answers. */
const RelayEvent = Object.freeze(
  /** @type {const} */ ({
    HEAD: "head",
    CHUNK: "chunk",
    END: "end",
    ERROR: "error"
  })
);

/** What becomes of the request an abort stops reading. */
const OnAbort = Object.freeze(
  /** @type {const} */ ({
    CANCEL: "cancel",
    KEEP: "keep"
  })
);

/** How the relay sends a request. */
const ProxyRoute = Object.freeze(
  /** @type {const} */ ({
    DIRECT: "direct",
    SYSTEM: "system",
    THROUGH: "through"
  })
);

/** Why a request got no whole response: the `reason` of an error event. */
const FailureReason = Object.freeze(
  /** @type {const} */ ({
    UPSTREAM: "upstream",
    TAKEN_OVER: "taken-over",
    STALLED: "stalled"
  })
);

module.exports = {
  RelayCommand,
  RelayEvent,
  OnAbort,
  ProxyRoute,
  FailureReason
};
