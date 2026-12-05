// @ts-check
// What a `defineRequest` entrypoint's requests go through. A channel lasts as long as the loader, or the built
// extension, so the response of a request goes to the handler registered when it arrives, not when it was sent
"use strict";

/** How long a response waits for a handler, which a swap registers within moments. */
const HANDLER_WAIT_MILLISECONDS = 120_000;
/** Prefixes the scope of a channel's requests, which are handed over, so none is ever taken over by another. */
const REQUEST_SCOPE_PREFIX = "request:";

/** @typedef {import("../../entrypoint/requests.ts").RequestSend<unknown>} RequestSend */
/** @typedef {Extract<import("../../entrypoint/define.ts").Entrypoint, { kind: "request" }>} RequestEntrypoint */
/** @typedef {import("../relay/generation-clock.cjs").Tag} Tag */
/** @typedef {{ response: Response } | { error: unknown }} Outcome */
/** @typedef {(parts: { outcome: Outcome, tag: unknown }) => Promise<void>} Receiver */
/** @typedef {{ receiver: Receiver | undefined, waiting: Set<(receiver: Receiver) => void>, fetch: typeof fetch }} Channel */

/** @type {Map<string, Channel>} */
const channels = new Map();

/**
 * Keeps a handler running as the code that registers it. A web extension host has no `async_hooks`, so there it is
 * the handler itself; this module is part of its bundle, which can import no Node builtin.
 * @param {Receiver} receiver
 * @returns {Receiver}
 */
function boundToCaller(receiver) {
  const hooks = globalThis.process?.getBuiltinModule?.("node:async_hooks");
  return hooks ? hooks.AsyncResource.bind(receiver) : receiver;
}

/** The handler registered now, else the next one; none when none comes. @param {Channel} channel */
function receiverOf(channel) {
  if (channel.receiver) {
    return Promise.resolve(channel.receiver);
  }

  return new Promise((/** @type {(receiver: Receiver | undefined) => void} */ resolve) => {
    const timer = setTimeout(() => {
      channel.waiting.delete(take);
      resolve(undefined);
    }, HANDLER_WAIT_MILLISECONDS);
    // A web worker's timer is a number
    timer.unref?.();
    /** @param {Receiver} receiver */
    function take(receiver) {
      clearTimeout(timer);
      resolve(receiver);
    }
    channel.waiting.add(take);
  });
}

/** @param {{ channel: Channel, sent: RequestSend }} parts */
async function send({ channel, sent: { input, init, tag } }) {
  /** @type {Outcome} */
  let outcome;
  try {
    outcome = { response: await channel.fetch(input, init) };
  } catch (error) {
    outcome = { error };
  }

  const receiver = await receiverOf(channel);
  if (!receiver) {
    if ("response" in outcome) {
      await outcome.response.body?.cancel();
    }

    return;
  }

  await receiver({
    outcome,
    tag
  });
}

/**
 * Calls the definition's handlers; what fails goes to `onError`, or is logged.
 * @param {{ definition: RequestEntrypoint, context: import("vscode").ExtensionContext }} registration
 * @returns {Receiver}
 */
function receiverFor({ definition, context }) {
  /** @param {{ error: unknown, tag: unknown }} failure */
  async function report({ error, tag }) {
    try {
      if (!definition.onError) {
        throw error;
      }

      await definition.onError({
        error,
        tag,
        context
      });
    } catch (unhandled) {
      console.error(`The request ${definition.id} failed`, unhandled);
    }
  }

  return async ({ outcome, tag }) => {
    if ("error" in outcome) {
      await report({
        error: outcome.error,
        tag
      });
      return;
    }

    try {
      await definition.onResponse({
        response: outcome.response,
        tag,
        context
      });
    } catch (error) {
      await report({
        error,
        tag
      });
    }
  };
}

/**
 * Registers the definition's handlers as the ones its channel hands responses to.
 * @param {object} parts
 * @param {RequestEntrypoint} parts.definition
 * @param {import("vscode").ExtensionContext} parts.context
 * @param {((tag: Tag) => typeof fetch) | undefined} [parts.fetchAs] The relay's, in `dev`.
 */
function openRequest({ definition, context, fetchAs }) {
  const known = channels.get(definition.id);
  /** @type {Channel} */
  const channel = known ?? {
    receiver: undefined,
    waiting: new Set(),
    fetch: globalThis.fetch
  };
  channels.set(definition.id, channel);
  channel.fetch =
    fetchAs?.({
      scope: `${REQUEST_SCOPE_PREFIX}${definition.id}`,
      generation: 0
    }) ?? ((...args) => globalThis.fetch(...args));
  // Bound, so a handler runs as the code of the generation that registers it, whoever sent the request
  const receiver = boundToCaller(
    receiverFor({
      definition,
      context
    })
  );
  channel.receiver = receiver;
  for (const take of channel.waiting) {
    take(receiver);
  }
  channel.waiting.clear();
  definition.connect({
    send: sent =>
      send({
        channel,
        sent
      })
  });
  return {
    dispose() {
      if (channel.receiver === receiver) {
        channel.receiver = undefined;
      }
    }
  };
}

module.exports = { openRequest };
