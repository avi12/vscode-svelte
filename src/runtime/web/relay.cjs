// @ts-check
// `fetch` for the host modules of a web worker. It lives outside every runner and generation, so a swap neither cancels
// nor resends a request in flight: a later generation of the same entrypoint that asks the same one is handed it
"use strict";

/** The methods whose request body is none, so two alike are the same request. */
const BODILESS = new Set(["GET", "HEAD"]);

/** @typedef {import("../relay/generation-clock.cjs").Tag} Tag */
/** @typedef {{ generation: number, response: Promise<Response> }} Held */
/**
 * @typedef {object} WebRelayParts
 * @property {import("../relay/generation-clock.cjs").GenerationClock} clock Tells the generations apart.
 * @property {() => string | undefined} currentScope The entrypoint the running code serves.
 * @property {typeof fetch} [send] What sends a request.
 */

/** @param {WebRelayParts} parts */
function createWebRelay({ clock, currentScope, send = (...args) => globalThis.fetch(...args) }) {
  /** @type {Map<string, Held>} */
  const inFlight = new Map();

  /** @param {{ args: Parameters<typeof fetch>, tag: Tag }} parts @returns {Promise<Response>} */
  function relayed({ args, tag }) {
    const [input, init] = args;
    const request = new Request(input, init);
    // A request with a body or a signal of its own is its caller's alone
    const isShareable = BODILESS.has(request.method) && !init?.signal;
    if (!isShareable) {
      return send(...args);
    }

    const key = JSON.stringify([tag.scope, request.method, request.url, [...request.headers]]);
    const held = inFlight.get(key);
    // Only a later generation takes over: the same one asking twice means two requests
    if (held && held.generation < tag.generation) {
      held.generation = tag.generation;
      return held.response.then(response => response.clone());
    }

    const response = send(...args);
    const mine = {
      generation: tag.generation,
      response
    };
    inFlight.set(key, mine);
    function forget() {
      if (inFlight.get(key) === mine) {
        inFlight.delete(key);
      }
    }
    response.then(forget, forget);
    // Kept whole for a later generation, while this caller reads its own copy
    return response.then(whole => whole.clone());
  }

  /** `fetch` for requests tagged as `tag`. @param {Tag} tag @returns {typeof fetch} */
  function fetchAs(tag) {
    return (...args) =>
      relayed({
        args,
        tag
      });
  }

  return {
    /** @type {typeof fetch} */
    fetch: (...args) => fetchAs(clock.tagFor(currentScope()))(...args),
    fetchAs
  };
}

module.exports = { createWebRelay };
